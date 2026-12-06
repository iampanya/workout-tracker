// Prisma implementation of the body ports. Owns every query of the body domain, maps rows to
// model types (Decimal → number, measured_at → ISO + the TIME_ZONE day) and scopes every method
// to the caller's user_id — isolation lives here, not in RLS. Multi-step writes run in one
// transaction each.

import { Prisma, type PrismaClient, type body_goals, type body_scans } from "@prisma/client";
import type { ManualMetrics } from "./manual";
import { toScanDateString } from "./metrics";
import { planGoalReplacement, sortGoals, type BodyGoal, type BodyScan, type MuscleGroupSetCount } from "./model";
import type { BodyDeps, BodyGoalRepository, BodyScanRepository, ManualSaveResult, TrainingVolume } from "./ports";
import { SCAN_METRIC_KEYS, type BodyScanInput, type GoalMetric, type ScanMetricKey } from "./schema";

function toBodyScan(row: body_scans): BodyScan {
  const metrics = {} as Record<ScanMetricKey, number | null>;
  for (const key of SCAN_METRIC_KEYS) {
    const value = row[key];
    metrics[key] = value === null ? null : Number(value);
  }
  return {
    id: row.id,
    measured_at: row.measured_at.toISOString(),
    scan_date: toScanDateString(row.measured_at),
    source: row.source,
    // Validated by bodyScanInputSchema on the way in.
    segments: (row.segments as BodyScan["segments"]) ?? null,
    report: (row.report as BodyScan["report"]) ?? null,
    ...metrics,
  };
}

// Every metric column, null when the scan omits it — so a re-import fully replaces the row.
function metricData(scan: BodyScanInput) {
  const data = {} as Record<ScanMetricKey, number | null>;
  for (const key of SCAN_METRIC_KEYS) data[key] = scan[key] ?? null;
  return { ...data, weight_kg: scan.weight_kg };
}

export function makeBodyScanRepository(db: PrismaClient): BodyScanRepository {
  return {
    async list(userId) {
      const rows = await db.body_scans.findMany({ where: { user_id: userId }, orderBy: { measured_at: "asc" } });
      return rows.map(toBodyScan);
    },

    async find(userId, scanId) {
      const row = await db.body_scans.findFirst({ where: { id: scanId, user_id: userId } });
      return row ? toBodyScan(row) : null;
    },

    async latestTwo(userId) {
      const rows = await db.body_scans.findMany({
        where: { user_id: userId },
        orderBy: { measured_at: "desc" },
        take: 2,
      });
      return rows.map(toBodyScan);
    },

    upsertMany(userId, source, scans) {
      return db.$transaction(
        async (tx) => {
          const replaced = await tx.body_scans.count({
            where: { user_id: userId, measured_at: { in: scans.map((s) => new Date(s.measured_at)) } },
          });
          for (const scan of scans) {
            const measuredAt = new Date(scan.measured_at);
            const data = {
              source,
              ...metricData(scan),
              // Prisma needs DbNull (not null) to write SQL NULL into a Json? column.
              segments: (scan.segments ?? Prisma.DbNull) as Prisma.InputJsonValue | typeof Prisma.DbNull,
              report: (scan.report ?? Prisma.DbNull) as Prisma.InputJsonValue | typeof Prisma.DbNull,
            };
            await tx.body_scans.upsert({
              where: { user_id_measured_at: { user_id: userId, measured_at: measuredAt } },
              create: { user_id: userId, measured_at: measuredAt, ...data },
              update: data,
            });
          }
          return { imported: scans.length, replaced };
        },
        { timeout: 30_000 }
      );
    },

    async saveManual(userId, measuredAt, metrics, scanId): Promise<ManualSaveResult> {
      try {
        return await saveManualInTransaction(db, userId, measuredAt, metrics, scanId);
      } catch (err) {
        // A concurrent save that slipped past the clash check hits unique(user_id, measured_at).
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          return { error: "duplicateTime" };
        }
        throw err;
      }
    },

    async delete(userId, scanId) {
      // Scoped by user_id; count === 0 means it doesn't exist or isn't theirs.
      const result = await db.body_scans.deleteMany({ where: { id: scanId, user_id: userId } });
      return result.count > 0;
    },
  };
}

// Both rejections are found before anything is written, so they return instead of throwing.
function saveManualInTransaction(
  db: PrismaClient,
  userId: string,
  measuredAt: Date,
  metrics: ManualMetrics,
  scanId: string | undefined
): Promise<ManualSaveResult> {
  return db.$transaction(async (tx) => {
    const clash = await tx.body_scans.findFirst({
      where: { user_id: userId, measured_at: measuredAt, ...(scanId ? { id: { not: scanId } } : {}) },
      select: { id: true },
    });
    if (clash) return { error: "duplicateTime" };

    const data = { measured_at: measuredAt, ...metrics };
    if (!scanId) {
      const row = await tx.body_scans.create({
        data: { user_id: userId, source: "manual", segments: Prisma.DbNull, report: Prisma.DbNull, ...data },
        select: { id: true },
      });
      return { id: row.id };
    }
    // Scoped by user_id and source; count === 0 means missing, imported, or not theirs.
    const result = await tx.body_scans.updateMany({ where: { id: scanId, user_id: userId, source: "manual" }, data });
    if (result.count === 0) return { error: "notFound" };
    return { id: scanId };
  });
}

function toBodyGoals(rows: body_goals[]): BodyGoal[] {
  return sortGoals(
    rows.map((row) => ({ metric: row.metric as GoalMetric, target: Number(row.target), start_value: Number(row.start_value) }))
  );
}

export function makeBodyGoalRepository(db: PrismaClient): BodyGoalRepository {
  return {
    async list(userId) {
      return toBodyGoals(await db.body_goals.findMany({ where: { user_id: userId } }));
    },

    replace(userId, goals) {
      return db.$transaction(async (tx) => {
        await tx.body_goals.deleteMany({
          where: { user_id: userId, metric: { notIn: goals.map((g) => g.metric) } },
        });
        const existing = new Set(
          (await tx.body_goals.findMany({ where: { user_id: userId }, select: { metric: true } })).map(
            (g) => g.metric as GoalMetric
          )
        );
        const latest = await tx.body_scans.findFirst({ where: { user_id: userId }, orderBy: { measured_at: "desc" } });
        const plan = planGoalReplacement(goals, existing, latest && toBodyScan(latest));

        for (const goal of plan.retarget) {
          await tx.body_goals.update({
            where: { user_id_metric: { user_id: userId, metric: goal.metric } },
            data: { target: goal.target },
          });
        }
        for (const goal of plan.create) {
          await tx.body_goals.create({
            data: { user_id: userId, metric: goal.metric, target: goal.target, start_value: goal.start_value },
          });
        }

        return toBodyGoals(await tx.body_goals.findMany({ where: { user_id: userId } }));
      });
    },
  };
}

export function makeTrainingVolume(db: PrismaClient): TrainingVolume {
  return {
    workingSetsByMuscleGroup(userId, from, to) {
      return db.$queryRaw<MuscleGroupSetCount[]>(Prisma.sql`
        select e.muscle_group, count(*)::int as sets
        from sets st
        join session_exercises se on se.id = st.session_exercise_id
        join sessions s on s.id = se.session_id
        join exercises e on e.id = st.exercise_id
        where st.user_id = ${userId}::uuid and s.user_id = ${userId}::uuid
          and not st.is_warmup and s.completed_at is not null
          and s.session_date >= ${from}::date and s.session_date <= ${to}::date
        group by e.muscle_group`);
    },
  };
}

export function makeBodyDeps(db: PrismaClient): BodyDeps {
  return {
    scans: makeBodyScanRepository(db),
    goals: makeBodyGoalRepository(db),
    volume: makeTrainingVolume(db),
    clock: { now: () => new Date() },
  };
}
