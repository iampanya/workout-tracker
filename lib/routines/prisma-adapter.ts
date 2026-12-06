// Prisma implementation of the routines ports. Owns every query of the routines domain and scopes
// every method to the caller's user_id — isolation lives here, not in RLS.

import type { PrismaClient } from "@prisma/client";
import { makeExerciseDeps } from "@/lib/exercises/prisma-adapter";
import {
  getVisibleExercise,
  listExercises,
  listRecentExerciseIds,
} from "@/lib/exercises/use-cases";
import { toRepRange } from "./rep-range";
import { toListItem } from "./model";
import type { ExerciseCatalog, RoutineDeps, RoutineRepository } from "./ports";

export function makeRoutineRepository(db: PrismaClient): RoutineRepository {
  return {
    async list(userId) {
      const rows = await db.routines.findMany({
        where: { user_id: userId },
        orderBy: { created_at: "desc" },
        include: {
          routine_exercises: {
            where: { user_id: userId },
            orderBy: { position: "asc" },
            select: { exercises: { select: { name: true } } },
          },
        },
      });
      return rows.map(({ routine_exercises, ...routine }) =>
        toListItem(routine, routine_exercises.map((re) => re.exercises.name))
      );
    },

    create(userId, routine) {
      return db.routines.create({
        data: { user_id: userId, name: routine.name, notes: routine.notes },
      });
    },

    async delete(userId, routineId) {
      await db.routines.deleteMany({ where: { id: routineId, user_id: userId } });
    },

    async findWithExercises(userId, routineId) {
      const routine = await db.routines.findFirst({ where: { id: routineId, user_id: userId } });
      if (!routine) return null;
      const rows = await db.routine_exercises.findMany({
        where: { routine_id: routineId, user_id: userId },
        orderBy: { position: "asc" },
        include: { exercises: { select: { id: true, name: true, muscle_group: true } } },
      });
      const exercises = rows.map(({ exercises: exercise, ...rest }) => ({ ...rest, exercise }));
      return { routine, exercises };
    },

    async isOwned(userId, routineId) {
      const routine = await db.routines.findFirst({
        where: { id: routineId, user_id: userId },
        select: { id: true },
      });
      return routine !== null;
    },

    async maxPosition(userId, routineId) {
      const row = await db.routine_exercises.findFirst({
        where: { routine_id: routineId, user_id: userId },
        orderBy: { position: "desc" },
        select: { position: true },
      });
      return row?.position ?? null;
    },

    insertExercise(userId, entry) {
      return db.routine_exercises.create({
        data: {
          routine_id: entry.routineId,
          user_id: userId,
          exercise_id: entry.exerciseId,
          position: entry.position,
          target_sets: entry.targetSets,
        },
      });
    },

    async removeExercise(userId, routineExerciseId) {
      await db.routine_exercises.deleteMany({ where: { id: routineExerciseId, user_id: userId } });
    },

    async siblingsOf(userId, routineExerciseId) {
      // One query: the caller's entries of the routine that holds this entry. Empty when the
      // entry is unknown or another user's (their rows fail the user_id filter).
      const rows = await db.routine_exercises.findMany({
        where: {
          user_id: userId,
          routines: { routine_exercises: { some: { id: routineExerciseId } } },
        },
        select: { id: true, position: true },
      });
      return rows.length > 0 ? rows : null;
    },

    async swapPositions(userId, a, b) {
      // Through a temporary position (-1) to dodge unique(routine_id, position); one transaction
      // so a failure can't leave an entry parked at -1.
      await db.$transaction([
        db.routine_exercises.update({ where: { id: a.id, user_id: userId }, data: { position: -1 } }),
        db.routine_exercises.update({ where: { id: b.id, user_id: userId }, data: { position: a.position } }),
        db.routine_exercises.update({ where: { id: a.id, user_id: userId }, data: { position: b.position } }),
      ]);
    },

    async updateTargetSets(userId, routineExerciseId, targetSets) {
      const result = await db.routine_exercises.updateMany({
        where: { id: routineExerciseId, user_id: userId },
        data: { target_sets: targetSets },
      });
      return result.count > 0;
    },

    async updateRepRange(userId, routineExerciseId, repRange) {
      const result = await db.routine_exercises.updateMany({
        where: { id: routineExerciseId, user_id: userId },
        data: { target_reps_min: repRange?.min ?? null, target_reps_max: repRange?.max ?? null },
      });
      return result.count > 0;
    },

    async targets(userId, routineId) {
      const rows = await db.routine_exercises.findMany({
        where: { routine_id: routineId, user_id: userId },
        select: { exercise_id: true, target_sets: true, target_reps_min: true, target_reps_max: true },
        orderBy: { position: "asc" },
      });
      return Object.fromEntries(
        rows.map((row) => [
          row.exercise_id,
          { targetSets: row.target_sets, repRange: toRepRange(row.target_reps_min, row.target_reps_max) },
        ])
      );
    },
  };
}

export function makeExerciseCatalog(db: PrismaClient): ExerciseCatalog {
  const exercises = makeExerciseDeps(db);
  return {
    isVisible: async (userId, exerciseId) =>
      (await getVisibleExercise(exercises, userId, exerciseId)) !== null,
    list: (userId) => listExercises(exercises, userId),
    recentIds: (userId) => listRecentExerciseIds(exercises, userId),
  };
}

export function makeRoutineDeps(db: PrismaClient): RoutineDeps {
  return { routines: makeRoutineRepository(db), catalog: makeExerciseCatalog(db) };
}
