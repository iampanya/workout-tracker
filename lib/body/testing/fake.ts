// In-memory implementation of the body ports, for unit tests (npm test, no database). The scan
// and goal repositories must behave like the Prisma adapter — repository.contract.ts runs the same
// cases against both, including per-user isolation. TrainingVolume is a SQL read model proven by
// the DB tests; here it serves seeded counts and records the windows it was asked for.

import { randomUUID } from "node:crypto";
import { toScanDateString } from "../metrics";
import { planGoalReplacement, sortGoals, type BodyGoal, type BodyScan, type MuscleGroupSetCount } from "../model";
import type { BodyDeps, ManualSaveResult } from "../ports";
import { SCAN_METRIC_KEYS, type GoalMetric, type ScanMetricKey } from "../schema";

type StoredScan = Omit<BodyScan, "measured_at" | "scan_date"> & { user_id: string; measured_at: Date };

export type FakeBodyState = {
  scans: StoredScan[];
  goals: (BodyGoal & { user_id: string })[];
  setCounts: Map<string, MuscleGroupSetCount[]>;
  volumeWindows: { userId: string; from: string; to: string }[];
  now: Date;
};

export type FakeBodyDeps = BodyDeps & { state: FakeBodyState };

function withoutUser<T extends { user_id: string }>(row: T): Omit<T, "user_id"> {
  const copy: Partial<T> = { ...row };
  delete copy.user_id;
  return copy as Omit<T, "user_id">;
}

const toBodyScan = (scan: StoredScan): BodyScan => ({
  ...withoutUser(scan),
  measured_at: scan.measured_at.toISOString(),
  scan_date: toScanDateString(scan.measured_at),
});

export function makeFakeBodyDeps(): FakeBodyDeps {
  const state: FakeBodyState = {
    scans: [],
    goals: [],
    setCounts: new Map(),
    volumeWindows: [],
    now: new Date("2026-11-01T03:00:00Z"),
  };
  const ownScans = (userId: string) =>
    state.scans
      .filter((s) => s.user_id === userId)
      .sort((a, b) => a.measured_at.getTime() - b.measured_at.getTime());
  const ownGoals = (userId: string) =>
    sortGoals(state.goals.filter((g) => g.user_id === userId).map(withoutUser));
  const atTime = (userId: string, time: Date) =>
    state.scans.find((s) => s.user_id === userId && s.measured_at.getTime() === time.getTime());

  return {
    state,
    clock: { now: () => state.now },

    scans: {
      async list(userId) {
        return ownScans(userId).map(toBodyScan);
      },

      async find(userId, scanId) {
        const scan = state.scans.find((s) => s.id === scanId && s.user_id === userId);
        return scan ? toBodyScan(scan) : null;
      },

      async latestTwo(userId) {
        return ownScans(userId).reverse().slice(0, 2).map(toBodyScan);
      },

      async upsertMany(userId, source, scans) {
        let replaced = 0;
        for (const scan of scans) {
          const measuredAt = new Date(scan.measured_at);
          const metrics = {} as Record<ScanMetricKey, number | null>;
          for (const key of SCAN_METRIC_KEYS) metrics[key] = scan[key] ?? null;
          const values = {
            source,
            segments: scan.segments ?? null,
            report: scan.report ?? null,
            ...metrics,
            weight_kg: scan.weight_kg,
          };
          const existing = atTime(userId, measuredAt);
          if (existing) {
            replaced += 1;
            Object.assign(existing, values);
          } else {
            state.scans.push({ id: randomUUID(), user_id: userId, measured_at: measuredAt, ...values });
          }
        }
        return { imported: scans.length, replaced };
      },

      async saveManual(userId, measuredAt, metrics, scanId): Promise<ManualSaveResult> {
        const clash = atTime(userId, measuredAt);
        if (clash && clash.id !== scanId) return { error: "duplicateTime" };
        if (!scanId) {
          const id = randomUUID();
          state.scans.push({
            id,
            user_id: userId,
            measured_at: measuredAt,
            source: "manual",
            segments: null,
            report: null,
            ...metrics,
          });
          return { id };
        }
        const scan = state.scans.find((s) => s.id === scanId && s.user_id === userId && s.source === "manual");
        if (!scan) return { error: "notFound" };
        Object.assign(scan, { measured_at: measuredAt, ...metrics });
        return { id: scanId };
      },

      async delete(userId, scanId) {
        const before = state.scans.length;
        state.scans = state.scans.filter((s) => !(s.id === scanId && s.user_id === userId));
        return state.scans.length < before;
      },
    },

    goals: {
      async list(userId) {
        return ownGoals(userId);
      },

      async replace(userId, goals) {
        const keep = new Set(goals.map((g) => g.metric));
        const existing = new Set<GoalMetric>(ownGoals(userId).filter((g) => keep.has(g.metric)).map((g) => g.metric));
        const latest = ownScans(userId).at(-1) ?? null;
        // Plan before writing anything, so a rejected set leaves the goals as they were.
        const plan = planGoalReplacement(goals, existing, latest);

        state.goals = state.goals.filter((g) => g.user_id !== userId || keep.has(g.metric));
        for (const { metric, target } of plan.retarget) {
          const goal = state.goals.find((g) => g.user_id === userId && g.metric === metric);
          if (goal) goal.target = target;
        }
        for (const goal of plan.create) state.goals.push({ ...goal, user_id: userId });
        return ownGoals(userId);
      },
    },

    volume: {
      async workingSetsByMuscleGroup(userId, from, to) {
        state.volumeWindows.push({ userId, from, to });
        return state.setCounts.get(userId) ?? [];
      },
    },
  };
}
