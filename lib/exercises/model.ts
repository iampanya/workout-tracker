// Exercises domain: entity types and rules. Pure — no Prisma, no framework.
//
// The entity shapes mirror the wire format the exercise screens already consume (snake_case):
// server actions return them as-is (createExerciseOption reads the created row).

import { resolveWeightStep, type WeightStep } from "@/lib/insights/progression";
import type { PrRecord } from "@/lib/pr";

export type Exercise = {
  id: string;
  // null for a preset (shared by everyone).
  user_id: string | null;
  name: string;
  muscle_group: string | null;
  is_preset: boolean;
  is_archived: boolean;
  created_at: Date;
};

// Only the columns the list UIs read (picker, exercises index, archive button).
export type ExerciseListItem = Pick<Exercise, "id" | "name" | "muscle_group" | "is_preset">;

// The exercise's PR and the day it was last done in a completed session (YYYY-MM-DD).
export type ExerciseStats = { pr: PrRecord | null; lastDate: string | null };

// One logged set of an exercise, with its session's day, for the progress page.
export type ExerciseHistorySet = {
  id: string;
  session_id: string;
  set_number: number;
  session_date: string;
  weight_kg: number;
  reps: number;
  is_warmup: boolean;
};

// Messages are part of the contract: tests match on them.
export const EXERCISE_ERRORS = {
  notOwned: "Exercise not found or not owned by user",
  notFound: "Exercise not found",
} as const;

// Presets are everyone's; a custom exercise is only its owner's.
export function isVisibleTo(exercise: Pick<Exercise, "user_id">, userId: string): boolean {
  return exercise.user_id === null || exercise.user_id === userId;
}

// What resolving weight steps needs, loaded by the WeightStepStore port.
export type WeightStepInputs = {
  // The requested exercises the user can see (others are left out of the result).
  exercises: { id: string; muscle_group: string | null }[];
  // The user's custom step per exercise id (exercise_settings).
  customKg: Record<string, number>;
  // Per exercise id, the top working weight of each completed session.
  loggedWeights: Record<string, number[]>;
};

// Per exercise: custom value → inferred from history → muscle-group default (resolveWeightStep).
export function resolveWeightSteps(inputs: WeightStepInputs): Record<string, WeightStep> {
  return Object.fromEntries(
    inputs.exercises.map((exercise) => [
      exercise.id,
      resolveWeightStep({
        customKg: inputs.customKg[exercise.id] ?? null,
        loggedWeights: inputs.loggedWeights[exercise.id] ?? [],
        muscleGroup: exercise.muscle_group,
      }),
    ])
  );
}
