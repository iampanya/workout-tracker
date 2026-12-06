import { z } from "zod";

export const MUSCLE_GROUPS = ["Chest", "Back", "Legs", "Shoulders", "Arms", "Core"] as const;
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

export function isMuscleGroup(value: unknown): value is MuscleGroup {
  return typeof value === "string" && (MUSCLE_GROUPS as readonly string[]).includes(value);
}

// Route ids are uuids; anything else would make Postgres reject the uuid cast (a 500), so pages
// check this first and answer 404 like for a missing row.
export function isUuid(value: string): boolean {
  return z.string().uuid().safeParse(value).success;
}

// Schema messages that reach the UI (via react-hook-form) are keys into the `validation`
// message namespace, not display text — see i18n/useValidationMessage.ts.
export const VALIDATION_KEYS = ["nameRequired", "nameTooLong", "notesTooLong"] as const;
export type ValidationKey = (typeof VALIDATION_KEYS)[number];

export function isValidationKey(value: unknown): value is ValidationKey {
  return typeof value === "string" && (VALIDATION_KEYS as readonly string[]).includes(value);
}

export const createExerciseSchema = z.object({
  name: z.string().trim().min(1, "nameRequired").max(100, "nameTooLong"),
  muscleGroup: z.enum(MUSCLE_GROUPS),
});

export const createRoutineSchema = z.object({
  name: z.string().trim().min(1, "nameRequired").max(100, "nameTooLong"),
  notes: z.string().trim().max(500).optional(),
});

export const addRoutineExerciseSchema = z.object({
  routineId: z.string().uuid(),
  exerciseId: z.string().uuid(),
  position: z.number().int().min(0),
  targetSets: z.number().int().min(1).optional(),
});

export const startSessionSchema = z.object({
  routineId: z.string().uuid().optional(),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
  name: z.string().trim().max(100).optional(),
});

export const logSetSchema = z.object({
  sessionExerciseId: z.string().uuid(),
  weightKg: z.number().positive().max(999.99),
  reps: z.number().int().positive().max(999),
  isWarmup: z.boolean(),
});

export const updateSetSchema = z.object({
  weightKg: z.number().positive().max(999.99),
  reps: z.number().int().positive().max(999),
  isWarmup: z.boolean(),
});

export const updateSessionNotesSchema = z.object({
  notes: z.string().max(500, "notesTooLong"),
});

export const updateRoutineTargetSetsSchema = z.object({
  targetSets: z.number().int().min(1).max(20).nullable(),
});

export const updateRoutineRepRangeSchema = z.object({
  repRange: z
    .object({ min: z.number().int().min(1).max(50), max: z.number().int().min(1).max(50) })
    .refine((range) => range.min <= range.max)
    .nullable(),
});

// Per-exercise weight step for the next-session target (exercise_settings.weight_step_kg,
// numeric(5,2) with CHECK > 0 AND <= 50). null = back to automatic.
export const updateWeightStepSchema = z.object({
  weightStepKg: z
    .number()
    .positive()
    .max(50)
    .refine((kg) => Math.abs(Math.round(kg * 100) - kg * 100) < 1e-6)
    .nullable(),
});

// --- Backup file (Export/Import) ---------------------------------------------
// Shape of the JSON produced by the Export button and accepted by Import. Row
// schemas stay permissive on the exact column set (extra keys are stripped by
// default) but strict on the identifiers/types the import RPC relies on, so a
// truncated or foreign file is rejected with a clear message before it reaches
// the database. `user_id` is intentionally absent — import always stamps the
// caller's id (see import_backup, latest in prisma/migrations/0005_backup_rep_ranges).
const backupExercise = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  muscle_group: z.string().nullable(),
  is_archived: z.boolean(),
  created_at: z.string(),
});

const backupRoutine = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  notes: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

const backupRoutineExercise = z.object({
  id: z.string().uuid(),
  routine_id: z.string().uuid(),
  exercise_id: z.string().uuid(),
  position: z.number().int(),
  target_sets: z.number().int().nullable(),
  // Optional: backups exported before rep ranges existed don't have these keys (import → NULL).
  target_reps_min: z.number().int().nullable().optional(),
  target_reps_max: z.number().int().nullable().optional(),
});

const backupSession = z.object({
  id: z.string().uuid(),
  routine_id: z.string().uuid().nullable(),
  name: z.string().nullable(),
  session_date: z.string(),
  started_at: z.string(),
  completed_at: z.string().nullable(),
  notes: z.string().nullable(),
});

const backupSessionExercise = z.object({
  id: z.string().uuid(),
  session_id: z.string().uuid(),
  exercise_id: z.string().uuid(),
  position: z.number().int(),
  notes: z.string().nullable(),
});

const backupSet = z.object({
  id: z.string().uuid(),
  session_exercise_id: z.string().uuid(),
  exercise_id: z.string().uuid(),
  set_number: z.number().int(),
  weight_kg: z.number(),
  reps: z.number().int(),
  is_warmup: z.boolean(),
  created_at: z.string(),
});

export const BACKUP_FORMAT = "workout-tracker-backup";
export const BACKUP_VERSION = 1;

export const backupFileSchema = z.object({
  format: z.literal(BACKUP_FORMAT, { message: "This file isn't a workout-tracker backup" }),
  version: z.literal(BACKUP_VERSION, { message: "Unsupported backup version" }),
  exported_at: z.string(),
  data: z.object({
    exercises: z.array(backupExercise),
    routines: z.array(backupRoutine),
    routine_exercises: z.array(backupRoutineExercise),
    sessions: z.array(backupSession),
    session_exercises: z.array(backupSessionExercise),
    sets: z.array(backupSet),
  }),
});

export type BackupFile = z.infer<typeof backupFileSchema>;
