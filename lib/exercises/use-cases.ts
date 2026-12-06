// Exercises use cases: fn(deps, userId, cmd). Commands arrive already parsed (the server action
// runs the zod schema), and every outside dependency comes in through `deps` (ports.ts), so these
// run against the in-memory fake in unit tests and against Prisma in the app.

import type { z } from "zod";
import { defaultWeightStep, type WeightStep } from "@/lib/insights/progression";
import type { createExerciseSchema, updateWeightStepSchema } from "@/lib/validation";
import {
  EXERCISE_ERRORS,
  resolveWeightSteps,
  type Exercise,
  type ExerciseListItem,
  type ExerciseStats,
} from "./model";
import type { ExerciseDeps } from "./ports";

export type CreateExerciseCmd = z.infer<typeof createExerciseSchema>;
export type UpdateWeightStepCmd = z.infer<typeof updateWeightStepSchema>;

// How many exercises the picker's "Recent" section shows.
export const RECENT_EXERCISES = 6;

export async function listExercises(
  deps: Pick<ExerciseDeps, "exercises">,
  userId: string,
  options: { includeArchived?: boolean } = {}
): Promise<ExerciseListItem[]> {
  return deps.exercises.listVisible(userId, options);
}

// One exercise the user can see (a preset or their own, archived included — history pages still
// open), or null for another user's custom exercise or an unknown id.
export async function getVisibleExercise(
  deps: Pick<ExerciseDeps, "exercises">,
  userId: string,
  exerciseId: string
) {
  return deps.exercises.findVisible(userId, exerciseId);
}

export async function createCustomExercise(
  deps: Pick<ExerciseDeps, "exercises">,
  userId: string,
  cmd: CreateExerciseCmd
): Promise<Exercise> {
  return deps.exercises.create(userId, { name: cmd.name, muscleGroup: cmd.muscleGroup ?? null });
}

export async function archiveExercise(
  deps: Pick<ExerciseDeps, "exercises">,
  userId: string,
  exerciseId: string
): Promise<void> {
  if (!(await deps.exercises.archive(userId, exerciseId))) {
    throw new Error(EXERCISE_ERRORS.notOwned);
  }
}

export async function listExerciseStats(
  deps: Pick<ExerciseDeps, "log">,
  userId: string
): Promise<Record<string, ExerciseStats>> {
  return deps.log.stats(userId);
}

// The picker's "Recent" section: newest first; ties on day fall back to completion time.
export async function listRecentExerciseIds(
  deps: Pick<ExerciseDeps, "log">,
  userId: string,
  limit = RECENT_EXERCISES
): Promise<string[]> {
  return deps.log.recentIds(userId, limit);
}

// The weight step the next-session target uses, per exercise. Exercises the user can't see are
// left out of the result.
export async function getWeightSteps(
  deps: Pick<ExerciseDeps, "weightSteps">,
  userId: string,
  exerciseIds: string[]
): Promise<Record<string, WeightStep>> {
  const ids = [...new Set(exerciseIds)];
  if (ids.length === 0) return {};
  return resolveWeightSteps(await deps.weightSteps.inputs(userId, ids));
}

// `weightStepKg: null` deletes the custom value (back to automatic). Returns the resolved step.
export async function setWeightStep(
  deps: Pick<ExerciseDeps, "exercises" | "weightSteps">,
  userId: string,
  exerciseId: string,
  cmd: UpdateWeightStepCmd
): Promise<WeightStep> {
  if (!(await deps.exercises.findVisible(userId, exerciseId))) {
    throw new Error(EXERCISE_ERRORS.notFound);
  }
  if (cmd.weightStepKg === null) {
    await deps.weightSteps.clearCustom(userId, exerciseId);
  } else {
    await deps.weightSteps.setCustom(userId, exerciseId, cmd.weightStepKg);
  }
  const step = (await getWeightSteps(deps, userId, [exerciseId]))[exerciseId];
  if (!step) throw new Error(EXERCISE_ERRORS.notFound);
  return step;
}

// Everything the progress page (/exercises/[exerciseId]) needs, in one round. null when the
// exercise isn't visible to the user (the page turns that into a 404).
export async function getExerciseProgressView(
  deps: ExerciseDeps,
  userId: string,
  exerciseId: string
) {
  const [exercise, history, pr, weightSteps] = await Promise.all([
    deps.exercises.findVisible(userId, exerciseId),
    deps.log.history(userId, exerciseId),
    deps.log.pr(userId, exerciseId),
    getWeightSteps(deps, userId, [exerciseId]),
  ]);
  if (!exercise) return null;
  const weightStep: WeightStep = weightSteps[exerciseId] ?? defaultWeightStep(exercise.muscle_group);
  return { exercise, history, pr, weightStep };
}
