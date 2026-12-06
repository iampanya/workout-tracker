// Transitional wrapper (refactor phase 4): the old `(db, userId, input)` API over the exercises use
// cases, so existing tests keep proving the behavior while callers move to lib/composition.
import type { PrismaClient } from "@prisma/client";
import { createExerciseSchema } from "@/lib/validation";
import { makeExerciseDeps } from "./prisma-adapter";
import * as uc from "./use-cases";
import type { Exercise, ExerciseListItem, ExerciseStats } from "./model";

export type { Exercise, ExerciseListItem, ExerciseStats };

export async function listExercises(
  db: PrismaClient,
  userId: string,
  options: { includeArchived?: boolean } = {}
): Promise<ExerciseListItem[]> {
  return uc.listExercises(makeExerciseDeps(db), userId, options);
}

export async function getVisibleExercise(db: PrismaClient, userId: string, exerciseId: string) {
  return uc.getVisibleExercise(makeExerciseDeps(db), userId, exerciseId);
}

export async function createCustomExerciseForUser(db: PrismaClient, userId: string, input: unknown): Promise<Exercise> {
  return uc.createCustomExercise(makeExerciseDeps(db), userId, createExerciseSchema.parse(input));
}

export async function archiveExerciseForUser(db: PrismaClient, userId: string, exerciseId: string): Promise<void> {
  return uc.archiveExercise(makeExerciseDeps(db), userId, exerciseId);
}

export async function listExerciseStats(db: PrismaClient, userId: string): Promise<Record<string, ExerciseStats>> {
  return uc.listExerciseStats(makeExerciseDeps(db), userId);
}

export async function listRecentExerciseIds(db: PrismaClient, userId: string, limit?: number): Promise<string[]> {
  return uc.listRecentExerciseIds(makeExerciseDeps(db), userId, limit);
}
