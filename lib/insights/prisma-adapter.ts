// Prisma implementation of the insights read model. Scopes every query to the caller's userId.

import type { PrismaClient } from "@prisma/client";
import { toDateOnlyString } from "@/lib/date";
import type { InsightsDeps, InsightsReadModel } from "./ports";

export function makeInsightsReadModel(db: PrismaClient): InsightsReadModel {
  return {
    async window(userId, from, to) {
      const inWindow = {
        user_id: userId,
        completed_at: { not: null },
        session_date: { gte: new Date(from), lte: new Date(to) },
      };
      // Both queries filter on the same window, so the routine query doesn't wait for the sessions.
      const [rows, routineRows] = await Promise.all([
        db.sessions.findMany({
          where: inWindow,
          orderBy: [{ session_date: "asc" }, { completed_at: "asc" }],
          select: {
            id: true,
            session_date: true,
            routine_id: true,
            session_exercises: {
              where: { user_id: userId },
              orderBy: { position: "asc" },
              select: {
                exercise_id: true,
                exercises: { select: { name: true, muscle_group: true } },
                sets: { where: { user_id: userId, is_warmup: false }, select: { weight_kg: true, reps: true } },
              },
            },
          },
        }),
        db.routine_exercises.findMany({
          where: { user_id: userId, routines: { user_id: userId, sessions: { some: inWindow } } },
          orderBy: [{ routine_id: "asc" }, { position: "asc" }],
          select: {
            routine_id: true,
            exercise_id: true,
            exercises: { select: { name: true } },
            routines: { select: { name: true } },
          },
        }),
      ]);

      return {
        sessions: rows.map((row) => ({
          id: row.id,
          date: toDateOnlyString(row.session_date),
          routineId: row.routine_id,
          exercises: row.session_exercises.map((se) => ({
            exerciseId: se.exercise_id,
            name: se.exercises.name,
            muscleGroup: se.exercises.muscle_group,
            sets: se.sets.map((s) => ({ weightKg: Number(s.weight_kg), reps: s.reps })),
          })),
        })),
        routineExercises: routineRows.map((row) => ({
          routineId: row.routine_id,
          routineName: row.routines.name,
          exerciseId: row.exercise_id,
          exerciseName: row.exercises.name,
        })),
      };
    },
  };
}

export function makeInsightsDeps(db: PrismaClient): InsightsDeps {
  return { insights: makeInsightsReadModel(db) };
}
