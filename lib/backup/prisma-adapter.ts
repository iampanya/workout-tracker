// Prisma implementation of the backup store. Scopes every read and the import to the caller.

import { Prisma, type PrismaClient } from "@prisma/client";
import { toDateOnlyString } from "@/lib/date";
import type { ImportSummary } from "./model";
import type { BackupDeps, BackupStore } from "./ports";

export function makeBackupStore(db: PrismaClient): BackupStore {
  return {
    // user_id is omitted (import always stamps the caller's id); presets (user_id IS NULL) are
    // excluded by the user_id filter. Timestamps become strings and weight_kg a number, matching
    // backupFileSchema.
    async exportData(userId) {
      const [exercises, routines, routineExercises, sessions, sessionExercises, sets] = await Promise.all([
        db.exercises.findMany({
          where: { user_id: userId },
          orderBy: { created_at: "asc" },
          select: { id: true, name: true, muscle_group: true, is_archived: true, created_at: true },
        }),
        db.routines.findMany({
          where: { user_id: userId },
          orderBy: { created_at: "asc" },
          select: { id: true, name: true, notes: true, created_at: true, updated_at: true },
        }),
        db.routine_exercises.findMany({
          where: { user_id: userId },
          orderBy: [{ routine_id: "asc" }, { position: "asc" }],
          select: {
            id: true,
            routine_id: true,
            exercise_id: true,
            position: true,
            target_sets: true,
            target_reps_min: true,
            target_reps_max: true,
          },
        }),
        db.sessions.findMany({
          where: { user_id: userId },
          orderBy: { started_at: "asc" },
          select: {
            id: true,
            routine_id: true,
            name: true,
            session_date: true,
            started_at: true,
            completed_at: true,
            notes: true,
          },
        }),
        db.session_exercises.findMany({
          where: { user_id: userId },
          orderBy: [{ session_id: "asc" }, { position: "asc" }],
          select: { id: true, session_id: true, exercise_id: true, position: true, notes: true },
        }),
        db.sets.findMany({
          where: { user_id: userId },
          orderBy: [{ session_exercise_id: "asc" }, { set_number: "asc" }],
          select: {
            id: true,
            session_exercise_id: true,
            exercise_id: true,
            set_number: true,
            weight_kg: true,
            reps: true,
            is_warmup: true,
            created_at: true,
          },
        }),
      ]);

      return {
        exercises: exercises.map((e) => ({ ...e, created_at: e.created_at.toISOString() })),
        routines: routines.map((r) => ({
          ...r,
          created_at: r.created_at.toISOString(),
          updated_at: r.updated_at.toISOString(),
        })),
        routine_exercises: routineExercises,
        sessions: sessions.map((s) => ({
          ...s,
          session_date: toDateOnlyString(s.session_date),
          started_at: s.started_at.toISOString(),
          completed_at: s.completed_at ? s.completed_at.toISOString() : null,
        })),
        session_exercises: sessionExercises,
        sets: sets.map((s) => ({
          ...s,
          weight_kg: Number(s.weight_kg),
          created_at: s.created_at.toISOString(),
        })),
      };
    },

    // The whole payload goes to the atomic import_backup function (one transaction; latest
    // definition in prisma/migrations/0005_backup_rep_ranges). The user id is passed explicitly
    // since the direct connection has no auth.uid().
    async importPayload(userId, file, mode) {
      const rows = await db.$queryRaw<{ import_backup: ImportSummary }[]>(Prisma.sql`
        select public.import_backup(${JSON.stringify(file)}::jsonb, ${mode}, ${userId}::uuid) as import_backup`);
      return rows[0].import_backup;
    },
  };
}

export function makeBackupDeps(db: PrismaClient): BackupDeps {
  return { backup: makeBackupStore(db), clock: { now: () => new Date() } };
}
