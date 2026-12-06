// Prisma implementation of the exercises ports. Owns every query of the exercises domain, maps
// rows to model types (Decimal → number, @db.Date → YYYY-MM-DD) and scopes every method to the
// caller's user_id — isolation lives here, not in RLS.

import { Prisma, type PrismaClient } from "@prisma/client";
import { toDateOnlyString } from "@/lib/date";
import type { ExerciseStats } from "./model";
import type { ExerciseDeps, ExerciseRepository, TrainingLog, WeightStepStore } from "./ports";

// Presets (user_id null) plus the user's own exercises.
const visibleTo = (userId: string) => ({ OR: [{ user_id: null }, { user_id: userId }] });

export function makeExerciseRepository(db: PrismaClient): ExerciseRepository {
  return {
    listVisible(userId, options = {}) {
      return db.exercises.findMany({
        where: { ...visibleTo(userId), ...(options.includeArchived ? {} : { is_archived: false }) },
        select: { id: true, name: true, muscle_group: true, is_preset: true },
        orderBy: [{ muscle_group: "asc" }, { name: "asc" }],
      });
    },

    findVisible(userId, exerciseId) {
      return db.exercises.findFirst({
        where: { id: exerciseId, ...visibleTo(userId) },
        select: { name: true, muscle_group: true },
      });
    },

    create(userId, exercise) {
      // The case-insensitive unique index exercises_user_name_key rejects a duplicate name.
      return db.exercises.create({
        data: { user_id: userId, name: exercise.name, muscle_group: exercise.muscleGroup, is_preset: false },
      });
    },

    async archive(userId, exerciseId) {
      // Scoped by user_id: presets (user_id null) and other users' exercises never match.
      const result = await db.exercises.updateMany({
        where: { id: exerciseId, user_id: userId },
        data: { is_archived: true },
      });
      return result.count > 0;
    },
  };
}

export function makeWeightStepStore(db: PrismaClient): WeightStepStore {
  return {
    async inputs(userId, ids) {
      const [exercises, settings, weights] = await Promise.all([
        db.exercises.findMany({
          where: { id: { in: ids }, ...visibleTo(userId) },
          select: { id: true, muscle_group: true },
        }),
        db.exercise_settings.findMany({
          where: { user_id: userId, exercise_id: { in: ids } },
          select: { exercise_id: true, weight_step_kg: true },
        }),
        // Per completed session, the heaviest working weight of each exercise (the "top set").
        // Ramp-ups and drop sets inside one session thus count once. Served by
        // sets_user_exercise_idx.
        db.$queryRaw<{ exercise_id: string; weight_kg: Prisma.Decimal | number }[]>(Prisma.sql`
          select st.exercise_id::text as exercise_id, max(st.weight_kg) as weight_kg
          from sets st
          join session_exercises se on se.id = st.session_exercise_id
          join sessions s on s.id = se.session_id
          where st.user_id = ${userId}::uuid
            and s.user_id = ${userId}::uuid
            and st.exercise_id = any(${ids}::uuid[])
            and s.completed_at is not null
            and not st.is_warmup
            and st.weight_kg > 0
          group by s.id, st.exercise_id`),
      ]);

      const loggedWeights: Record<string, number[]> = {};
      for (const row of weights) {
        (loggedWeights[row.exercise_id] ??= []).push(Number(row.weight_kg));
      }
      return {
        exercises,
        customKg: Object.fromEntries(settings.map((row) => [row.exercise_id, Number(row.weight_step_kg)])),
        loggedWeights,
      };
    },

    async setCustom(userId, exerciseId, weightStepKg) {
      await db.exercise_settings.upsert({
        where: { user_id_exercise_id: { user_id: userId, exercise_id: exerciseId } },
        create: { user_id: userId, exercise_id: exerciseId, weight_step_kg: weightStepKg },
        update: { weight_step_kg: weightStepKg, updated_at: new Date() },
      });
    },

    async clearCustom(userId, exerciseId) {
      await db.exercise_settings.deleteMany({ where: { user_id: userId, exercise_id: exerciseId } });
    },
  };
}

// Cap on how many recent sets the progress chart loads. Fetched newest-first (so the cap keeps
// recent data) then reversed to chronological order, which consumers rely on.
const HISTORY_LIMIT = 500;

export function makeTrainingLog(db: PrismaClient): TrainingLog {
  return {
    async history(userId, exerciseId) {
      const rows = await db.sets.findMany({
        where: { user_id: userId, exercise_id: exerciseId },
        orderBy: { created_at: "desc" },
        take: HISTORY_LIMIT,
        select: {
          id: true,
          weight_kg: true,
          reps: true,
          is_warmup: true,
          set_number: true,
          session_exercises: { select: { sessions: { select: { id: true, session_date: true } } } },
        },
      });
      return rows
        .map((row) => ({
          id: row.id,
          session_id: row.session_exercises.sessions.id,
          set_number: row.set_number,
          weight_kg: Number(row.weight_kg),
          reps: row.reps,
          is_warmup: row.is_warmup,
          session_date: toDateOnlyString(row.session_exercises.sessions.session_date),
        }))
        .reverse();
    },

    async pr(userId, exerciseId) {
      const rows = await db.$queryRaw<{ pr_weight_kg: string | number; pr_reps: number }[]>(Prisma.sql`
        select pr_weight_kg, pr_reps from exercise_prs
        where user_id = ${userId}::uuid and exercise_id = ${exerciseId}::uuid
        limit 1`);
      return rows.length > 0 ? { weightKg: Number(rows[0].pr_weight_kg), reps: rows[0].pr_reps } : null;
    },

    async stats(userId) {
      const [prs, lastDone] = await Promise.all([
        db.$queryRaw<{ exercise_id: string; pr_weight_kg: string | number; pr_reps: number }[]>(Prisma.sql`
          select exercise_id::text as exercise_id, pr_weight_kg, pr_reps from exercise_prs
          where user_id = ${userId}::uuid`),
        db.$queryRaw<{ exercise_id: string; last_date: Date }[]>(Prisma.sql`
          select se.exercise_id::text as exercise_id, max(s.session_date) as last_date
          from session_exercises se
          join sessions s on s.id = se.session_id
          where se.user_id = ${userId}::uuid and s.user_id = ${userId}::uuid
            and s.completed_at is not null
          group by se.exercise_id`),
      ]);

      const stats: Record<string, ExerciseStats> = {};
      for (const row of lastDone) {
        stats[row.exercise_id] = { pr: null, lastDate: toDateOnlyString(row.last_date) };
      }
      for (const row of prs) {
        if (row.exercise_id === null || row.pr_weight_kg === null) continue;
        stats[row.exercise_id] = {
          lastDate: stats[row.exercise_id]?.lastDate ?? null,
          pr: { weightKg: Number(row.pr_weight_kg), reps: row.pr_reps },
        };
      }
      return stats;
    },

    async recentIds(userId, limit) {
      const rows = await db.$queryRaw<{ exercise_id: string }[]>(Prisma.sql`
        select se.exercise_id::text as exercise_id
        from session_exercises se
        join sessions s on s.id = se.session_id
        join exercises e on e.id = se.exercise_id
        where se.user_id = ${userId}::uuid and s.user_id = ${userId}::uuid
          and s.completed_at is not null and not e.is_archived
        group by se.exercise_id
        order by max(s.session_date) desc, max(s.completed_at) desc
        limit ${limit}`);
      return rows.map((row) => row.exercise_id);
    },
  };
}

export function makeExerciseDeps(db: PrismaClient): ExerciseDeps {
  return {
    exercises: makeExerciseRepository(db),
    weightSteps: makeWeightStepStore(db),
    log: makeTrainingLog(db),
  };
}
