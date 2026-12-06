// Prisma implementation of the dashboard read model. Scopes every query to the caller's userId.

import { Prisma, type PrismaClient } from "@prisma/client";
import { toDateOnlyString } from "@/lib/date";
import { makeSessionDeps } from "@/lib/sessions/prisma-adapter";
import { getSessionPrs } from "@/lib/sessions/use-cases";
import type { DashboardDeps, DashboardReadModel } from "./ports";

export function makeDashboardReadModel(db: PrismaClient): DashboardReadModel {
  const sessions = makeSessionDeps(db);
  return {
    async completedSessionDays(userId, from, to) {
      const rows = await db.sessions.findMany({
        where: {
          user_id: userId,
          completed_at: { not: null },
          session_date: { gte: new Date(from), lte: new Date(to) },
        },
        orderBy: { session_date: "desc" },
        select: { id: true, session_date: true },
      });
      return rows.map((s) => ({ id: s.id, date: toDateOnlyString(s.session_date) }));
    },

    async workingVolumeKg(userId, sessionIds) {
      const sets = await db.sets.findMany({
        where: {
          user_id: userId,
          is_warmup: false,
          session_exercises: { session_id: { in: sessionIds } },
        },
        select: { weight_kg: true, reps: true },
      });
      return sets.reduce((sum, s) => sum + Number(s.weight_kg) * s.reps, 0);
    },

    // exercise_prs is a view, not a Prisma model, so it's read with raw SQL; names come from a
    // second query.
    async topPrs(userId, limit) {
      const prs = await db.$queryRaw<
        { exercise_id: string; pr_weight_kg: string | number; pr_reps: number }[]
      >(Prisma.sql`
        select exercise_id, pr_weight_kg, pr_reps from exercise_prs
        where user_id::text = ${userId}
        order by pr_weight_kg desc, pr_reps desc
        limit ${limit}`);

      const rows = prs.filter((row) => row.exercise_id !== null && row.pr_weight_kg !== null);
      if (rows.length === 0) return [];

      const exercises = await db.exercises.findMany({
        where: { id: { in: rows.map((r) => r.exercise_id) } },
        select: { id: true, name: true },
      });
      const nameById = new Map(exercises.map((e) => [e.id, e.name]));
      return rows
        .filter((row) => nameById.has(row.exercise_id))
        .map((row) => ({
          exerciseId: row.exercise_id,
          exerciseName: nameById.get(row.exercise_id)!,
          weightKg: Number(row.pr_weight_kg),
          reps: row.pr_reps,
        }));
    },

    async lastCompletedSessionId(userId) {
      const last = await db.sessions.findFirst({
        where: { user_id: userId, completed_at: { not: null } },
        orderBy: { completed_at: "desc" },
        select: { id: true },
      });
      return last?.id ?? null;
    },

    sessionPrs: (userId, sessionId) => getSessionPrs(sessions, userId, sessionId),
  };
}

export function makeDashboardDeps(db: PrismaClient): DashboardDeps {
  return { dashboard: makeDashboardReadModel(db) };
}
