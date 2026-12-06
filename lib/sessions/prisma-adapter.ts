// Prisma implementation of the sessions ports. Owns every query of the sessions domain, maps rows
// to model types (weight_kg Decimal → number, @db.Date → YYYY-MM-DD) and scopes every method to
// the caller's user_id — isolation lives here, not in RLS.

import { Prisma, type PrismaClient, type sessions, type sets } from "@prisma/client";
import { toDateOnlyString } from "@/lib/date";
import type { PrRecord } from "@/lib/pr";
import { isBetterSet } from "@/lib/pr";
import { makeExerciseDeps } from "@/lib/exercises/prisma-adapter";
import {
  getVisibleExercise,
  getWeightSteps,
  listExercises,
  listRecentExerciseIds,
} from "@/lib/exercises/use-cases";
import { makeRoutineDeps } from "@/lib/routines/prisma-adapter";
import { getRoutineExercises, getRoutineTargets } from "@/lib/routines/use-cases";
import type { LastSession } from "./last-session";
import { sessionDurationMinutes } from "./summary";
import type { CompletedSession, SessionPr, SetEntry } from "./model";
import type {
  ExerciseCatalog,
  LoggingReader,
  RoutineTemplates,
  SessionDeps,
  SessionReadModel,
  SessionRepository,
  SetRepository,
  TrainingHistory,
  WeightStepReader,
} from "./ports";

function toSetEntry(s: sets): SetEntry {
  return { ...s, weight_kg: Number(s.weight_kg) };
}

// A session row as the string-dated CompletedSession the UI consumes (session_date YYYY-MM-DD,
// timestamps ISO) — one mapper for history and the in-progress list.
function toCompletedSession(s: sessions): CompletedSession {
  return {
    id: s.id,
    user_id: s.user_id,
    routine_id: s.routine_id,
    name: s.name,
    session_date: toDateOnlyString(s.session_date),
    started_at: s.started_at.toISOString(),
    completed_at: s.completed_at ? s.completed_at.toISOString() : null,
    notes: s.notes,
  };
}

export function makeSessionRepository(db: PrismaClient): SessionRepository {
  return {
    async create(userId, session, exercises) {
      const created = await db.sessions.create({
        data: {
          user_id: userId,
          routine_id: session.routineId,
          name: session.name,
          session_date: new Date(session.sessionDate),
        },
      });
      if (exercises.length > 0) {
        await db.session_exercises.createMany({
          data: exercises.map((entry) => ({
            session_id: created.id,
            user_id: userId,
            exercise_id: entry.exerciseId,
            position: entry.position,
          })),
        });
      }
      return created;
    },

    async isOwned(userId, sessionId) {
      const session = await db.sessions.findFirst({
        where: { id: sessionId, user_id: userId },
        select: { id: true },
      });
      return session !== null;
    },

    async maxExercisePosition(userId, sessionId) {
      const row = await db.session_exercises.findFirst({
        where: { session_id: sessionId, user_id: userId },
        orderBy: { position: "desc" },
        select: { position: true },
      });
      return row?.position ?? null;
    },

    insertExercise(userId, sessionId, exerciseId, position) {
      return db.session_exercises.create({
        data: { session_id: sessionId, user_id: userId, exercise_id: exerciseId, position },
      });
    },

    async deleteExercise(userId, sessionExerciseId) {
      const result = await db.session_exercises.deleteMany({
        where: { id: sessionExerciseId, user_id: userId },
      });
      return result.count > 0;
    },

    async exerciseSetCounts(userId, sessionId) {
      const list = await db.session_exercises.findMany({
        where: { session_id: sessionId, user_id: userId },
        select: { id: true, sets: { select: { id: true } } },
      });
      return list.map((se) => se.sets.length);
    },

    async complete(userId, sessionId, at) {
      await db.sessions.updateMany({
        where: { id: sessionId, user_id: userId },
        data: { completed_at: at },
      });
    },

    async delete(userId, sessionId) {
      await db.sessions.deleteMany({ where: { id: sessionId, user_id: userId } });
    },

    async updateNotes(userId, sessionId, notes) {
      const result = await db.sessions.updateMany({
        where: { id: sessionId, user_id: userId },
        data: { notes },
      });
      return result.count > 0;
    },
  };
}

export function makeSetRepository(db: PrismaClient): SetRepository {
  return {
    async exerciseOfSessionExercise(userId, sessionExerciseId) {
      const row = await db.session_exercises.findFirst({
        where: { id: sessionExerciseId, user_id: userId },
        select: { exercise_id: true },
      });
      return row?.exercise_id ?? null;
    },

    async exerciseOfSet(userId, setId) {
      const row = await db.sets.findFirst({
        where: { id: setId, user_id: userId },
        select: { exercise_id: true },
      });
      return row?.exercise_id ?? null;
    },

    async maxSetNumber(userId, sessionExerciseId) {
      const row = await db.sets.findFirst({
        where: { session_exercise_id: sessionExerciseId, user_id: userId },
        orderBy: { set_number: "desc" },
        select: { set_number: true },
      });
      return row?.set_number ?? null;
    },

    async insert(userId, entry) {
      const set = await db.sets.create({
        data: {
          session_exercise_id: entry.sessionExerciseId,
          user_id: userId,
          exercise_id: entry.exerciseId,
          set_number: entry.setNumber,
          weight_kg: entry.weightKg,
          reps: entry.reps,
          is_warmup: entry.isWarmup,
        },
      });
      return toSetEntry(set);
    },

    async update(userId, setId, values) {
      // Throws (P2025) when the set isn't the caller's.
      const set = await db.sets.update({
        where: { id: setId, user_id: userId },
        data: { weight_kg: values.weightKg, reps: values.reps, is_warmup: values.isWarmup },
      });
      return toSetEntry(set);
    },

    async delete(userId, setId) {
      await db.sets.deleteMany({ where: { id: setId, user_id: userId } });
    },
  };
}

// The "Last" hint reads the newest session; the next-session target compares the newest two.
const RECENT_SESSION_COUNT = 2;

type BestSetRow = { exercise_id: string; weight_kg: string | number; reps: number };

export function makeTrainingHistory(db: PrismaClient): TrainingHistory {
  return {
    // exercise_prs is a view (not a Prisma model), so it's read with raw SQL. Raw queries cast the
    // parameter, not the column (`user_id = ${id}::uuid`), so Postgres can use the indexes.
    async priorPr(userId, exerciseId) {
      const rows = await db.$queryRaw<{ pr_weight_kg: string | number; pr_reps: number }[]>`
        select pr_weight_kg, pr_reps from exercise_prs
        where user_id = ${userId}::uuid and exercise_id = ${exerciseId}::uuid
        limit 1`;
      return rows.length > 0
        ? { weightKg: Number(rows[0].pr_weight_kg), reps: rows[0].pr_reps }
        : null;
    },

    async priorPrs(userId, exerciseIds) {
      if (exerciseIds.length === 0) return {};
      const rows = await db.$queryRaw<
        { exercise_id: string; pr_weight_kg: string | number; pr_reps: number }[]
      >(Prisma.sql`
        select exercise_id::text as exercise_id, pr_weight_kg, pr_reps from exercise_prs
        where user_id = ${userId}::uuid and exercise_id = any(${exerciseIds}::uuid[])`);
      return Object.fromEntries(
        rows
          .filter((row) => row.exercise_id !== null && row.pr_weight_kg !== null)
          .map((row) => [row.exercise_id, { weightKg: Number(row.pr_weight_kg), reps: row.pr_reps }])
      );
    },

    // For each exercise, the sets of the user's most recent *completed* sessions that included it,
    // newest first, excluding `excludeSessionId` (the session being logged right now).
    async recentSessionSets(userId, exerciseIds, excludeSessionId) {
      if (exerciseIds.length === 0) return {};
      // Sessions (not session_exercises rows) are ranked per exercise: latest by session date,
      // then by completion time for two sessions on the same day (id breaks an exact tie).
      // dense_rank gives every entry of an exercise logged twice in one session the same rank, so
      // it counts once.
      const recent = await db.$queryRaw<
        { id: string; exercise_id: string; session_id: string; session_date: Date }[]
      >(Prisma.sql`
        select id, exercise_id, session_id, session_date from (
          select se.id::text as id, se.exercise_id::text as exercise_id, s.id::text as session_id,
            s.session_date, se.position,
            dense_rank() over (
              partition by se.exercise_id order by s.session_date desc, s.completed_at desc, s.id
            ) as rn
          from session_exercises se
          join sessions s on s.id = se.session_id
          where se.user_id = ${userId}::uuid
            and s.user_id = ${userId}::uuid
            and se.exercise_id = any(${exerciseIds}::uuid[])
            and s.completed_at is not null
            and s.id <> ${excludeSessionId}::uuid
        ) ranked
        where rn <= ${RECENT_SESSION_COUNT}
        order by exercise_id, rn, position`);
      if (recent.length === 0) return {};

      const sets = await db.sets.findMany({
        where: { user_id: userId, session_exercise_id: { in: recent.map((row) => row.id) } },
        orderBy: { set_number: "asc" },
        select: { session_exercise_id: true, weight_kg: true, reps: true, is_warmup: true },
      });

      // Rows arrive grouped by (exercise, session) in rank order, entries by position, so
      // consecutive rows of the same session merge into one LastSession.
      const setsByEntry = new Map<string, LastSession["sets"]>();
      for (const set of sets) {
        const list = setsByEntry.get(set.session_exercise_id) ?? [];
        list.push({ weight_kg: Number(set.weight_kg), reps: set.reps, is_warmup: set.is_warmup });
        setsByEntry.set(set.session_exercise_id, list);
      }
      const result: Record<string, LastSession[]> = {};
      let lastKey = "";
      for (const row of recent) {
        const rowSets = setsByEntry.get(row.id) ?? [];
        const key = `${row.exercise_id}:${row.session_id}`;
        const sessions = (result[row.exercise_id] ??= []);
        if (key === lastKey) {
          sessions[sessions.length - 1].sets.push(...rowSets);
        } else {
          sessions.push({ sessionDate: toDateOnlyString(row.session_date), sets: rowSets });
          lastKey = key;
        }
      }
      return result;
    },

    // Exercises where this session's top working set (heaviest, then most reps) beat the best
    // working set of earlier sessions. An exercise done for the first time has no record to beat,
    // so it isn't listed (otherwise a new user's every exercise is a "PR").
    async sessionPrs(userId, sessionId) {
      const session = await db.sessions.findFirst({
        where: { id: sessionId, user_id: userId },
        select: { started_at: true },
      });
      if (!session) return [];

      // DISTINCT ON picks one row per exercise: the first in weight-desc, reps-desc order.
      const sessionBest = await db.$queryRaw<BestSetRow[]>(Prisma.sql`
        select distinct on (st.exercise_id) st.exercise_id::text as exercise_id, st.weight_kg, st.reps
        from sets st
        join session_exercises se on se.id = st.session_exercise_id
        where st.user_id = ${userId}::uuid and se.session_id = ${sessionId}::uuid
          and not st.is_warmup
        order by st.exercise_id, st.weight_kg desc, st.reps desc`);
      if (sessionBest.length === 0) return [];

      const exerciseIds = sessionBest.map((row) => row.exercise_id);
      const [priorBest, exercises] = await Promise.all([
        db.$queryRaw<BestSetRow[]>(Prisma.sql`
          select distinct on (st.exercise_id) st.exercise_id::text as exercise_id, st.weight_kg, st.reps
          from sets st
          join session_exercises se on se.id = st.session_exercise_id
          join sessions s on s.id = se.session_id
          where st.user_id = ${userId}::uuid and s.user_id = ${userId}::uuid
            and st.exercise_id = any(${exerciseIds}::uuid[])
            and s.id <> ${sessionId}::uuid and s.started_at < ${session.started_at}
            and not st.is_warmup
          order by st.exercise_id, st.weight_kg desc, st.reps desc`),
        db.exercises.findMany({
          where: { id: { in: exerciseIds } },
          select: { id: true, name: true },
        }),
      ]);

      const toRecord = (row: BestSetRow): PrRecord => ({
        weightKg: Number(row.weight_kg),
        reps: row.reps,
      });
      const priorByExercise = new Map(priorBest.map((row) => [row.exercise_id, toRecord(row)]));
      const nameById = new Map(exercises.map((e) => [e.id, e.name]));

      return sessionBest
        .filter((row) => nameById.has(row.exercise_id))
        .map(
          (row): SessionPr => ({
            exerciseId: row.exercise_id,
            exerciseName: nameById.get(row.exercise_id)!,
            ...toRecord(row),
          })
        )
        .filter((pr) => {
          const prior = priorByExercise.get(pr.exerciseId);
          return prior !== undefined && isBetterSet(pr, prior);
        })
        .sort((a, b) => b.weightKg - a.weightKg || b.reps - a.reps);
    },
  };
}

export function makeLoggingReader(db: PrismaClient): LoggingReader {
  return {
    async sessionHeader(userId, sessionId) {
      const session = await db.sessions.findFirst({
        where: { id: sessionId, user_id: userId },
        include: { routines: { select: { name: true } } },
      });
      if (!session) return null;
      return {
        routineId: session.routine_id,
        name: session.name,
        routineName: session.routines?.name ?? null,
        startedAt: session.started_at,
        notes: session.notes,
      };
    },

    async sessionExercisesWithSets(userId, sessionId) {
      const rows = await db.session_exercises.findMany({
        where: { session_id: sessionId, user_id: userId },
        orderBy: { position: "asc" },
        include: { exercises: { select: { name: true, muscle_group: true } }, sets: true },
      });
      return rows.map((se) => ({
        id: se.id,
        exercise_id: se.exercise_id,
        exercises: se.exercises,
        sets: se.sets.map(toSetEntry),
      }));
    },
  };
}

// Read side: the view shapes history, the dashboard and the layout render.
export function makeSessionReadModel(db: PrismaClient): SessionReadModel {
  return {
    async inProgress(userId) {
      const rows = await db.sessions.findMany({
        where: { user_id: userId, completed_at: null },
        orderBy: { started_at: "desc" },
        include: { routines: { select: { name: true } } },
      });
      return rows.map(({ routines, ...session }) => ({
        ...toCompletedSession(session),
        routineName: routines?.name ?? null,
      }));
    },

    async completedList(userId, page) {
      const rows = await db.sessions.findMany({
        where: { user_id: userId, completed_at: { not: null } },
        orderBy: [{ session_date: "desc" }, { completed_at: "desc" }],
        include: {
          routines: { select: { name: true } },
          _count: { select: { session_exercises: true } },
        },
        take: page.take,
        skip: page.skip,
      });
      if (rows.length === 0) return [];

      const sets = await db.sets.findMany({
        where: { user_id: userId, session_exercises: { session_id: { in: rows.map((r) => r.id) } } },
        select: {
          weight_kg: true,
          reps: true,
          is_warmup: true,
          session_exercises: { select: { session_id: true } },
        },
      });
      const totals = new Map<string, { setCount: number; volumeKg: number }>();
      for (const set of sets) {
        const id = set.session_exercises.session_id;
        const entry = totals.get(id) ?? { setCount: 0, volumeKg: 0 };
        // Working sets only, matching volume/PRs (and computeSessionSummary).
        if (!set.is_warmup) {
          entry.setCount += 1;
          entry.volumeKg += Number(set.weight_kg) * set.reps;
        }
        totals.set(id, entry);
      }

      return rows.map(({ routines, _count, ...session }) => {
        const serialized = toCompletedSession(session);
        const total = totals.get(session.id) ?? { setCount: 0, volumeKg: 0 };
        return {
          ...serialized,
          routineName: routines?.name ?? null,
          stats: {
            exerciseCount: _count.session_exercises,
            setCount: total.setCount,
            volumeKg: Math.round(total.volumeKg),
            durationMin: sessionDurationMinutes(serialized.started_at, serialized.completed_at),
          },
        };
      });
    },

    async detail(userId, sessionId) {
      const sessionRow = await db.sessions.findFirst({
        where: { id: sessionId, user_id: userId },
        include: { routines: { select: { name: true } } },
      });
      if (!sessionRow) return null;
      const { routines, ...session } = sessionRow;

      const sessionExercises = await db.session_exercises.findMany({
        where: { session_id: sessionId, user_id: userId },
        orderBy: { position: "asc" },
        include: {
          exercises: { select: { id: true, name: true } },
          sets: { select: { weight_kg: true, reps: true, is_warmup: true, set_number: true } },
        },
      });

      return {
        session: { ...toCompletedSession(session), routineName: routines?.name ?? null },
        exercises: sessionExercises.map((se) => ({
          exerciseId: se.exercises.id,
          exerciseName: se.exercises.name,
          sets: [...se.sets]
            .sort((a, b) => a.set_number - b.set_number)
            .map((s) => ({
              weight_kg: Number(s.weight_kg),
              reps: s.reps,
              is_warmup: s.is_warmup,
              set_number: s.set_number,
            })),
        })),
      };
    },

    async previousRoutineRun(userId, sessionId) {
      const session = await db.sessions.findFirst({
        where: { id: sessionId, user_id: userId },
        select: { routine_id: true, started_at: true },
      });
      if (!session?.routine_id) return null;

      const previous = await db.sessions.findFirst({
        where: {
          user_id: userId,
          routine_id: session.routine_id,
          id: { not: sessionId },
          completed_at: { not: null },
          started_at: { lt: session.started_at },
        },
        orderBy: { started_at: "desc" },
        select: { id: true, session_date: true },
      });
      if (!previous) return null;

      const sets = await db.sets.findMany({
        where: { user_id: userId, is_warmup: false, session_exercises: { session_id: previous.id } },
        select: { weight_kg: true, reps: true },
      });
      return {
        sessionId: previous.id,
        sessionDate: toDateOnlyString(previous.session_date),
        volumeKg: Math.round(sets.reduce((sum, set) => sum + Number(set.weight_kg) * set.reps, 0)),
      };
    },
  };
}

// Ports owned by other domains: delegate to the routines and exercises use cases.
export function makeExerciseCatalog(db: PrismaClient): ExerciseCatalog {
  const exercises = makeExerciseDeps(db);
  return {
    isVisible: async (userId, exerciseId) =>
      (await getVisibleExercise(exercises, userId, exerciseId)) !== null,
    list: (userId) => listExercises(exercises, userId),
    recentIds: (userId) => listRecentExerciseIds(exercises, userId),
  };
}

export function makeRoutineTemplates(db: PrismaClient): RoutineTemplates {
  const routines = makeRoutineDeps(db);
  return {
    async exercisesFor(userId, routineId) {
      const { exercises } = await getRoutineExercises(routines, userId, routineId);
      return exercises.map((e) => ({ exerciseId: e.exercise_id, position: e.position }));
    },
    targets: (userId, routineId) => getRoutineTargets(routines, userId, routineId),
  };
}

export function makeWeightStepReader(db: PrismaClient): WeightStepReader {
  const exercises = makeExerciseDeps(db);
  return { forExercises: (userId, exerciseIds) => getWeightSteps(exercises, userId, exerciseIds) };
}

export function makeSessionDeps(db: PrismaClient): SessionDeps {
  return {
    sessions: makeSessionRepository(db),
    sets: makeSetRepository(db),
    history: makeTrainingHistory(db),
    logging: makeLoggingReader(db),
    readModel: makeSessionReadModel(db),
    catalog: makeExerciseCatalog(db),
    routines: makeRoutineTemplates(db),
    weightSteps: makeWeightStepReader(db),
    clock: { now: () => new Date() },
  };
}
