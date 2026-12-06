// Test-only: the `(db, userId, input)` exercises API over the use cases (zod parse included), used
// by DB tests — this domain's and others' (sessions, routines, insights, dashboard) — to seed and
// read exercises. Never app code: the app parses in lib/actions/exercises.ts and gets its deps
// from lib/composition.
import type { PrismaClient } from "@prisma/client";
import type { WeightStep } from "@/lib/insights/progression";
import type { PrRecord } from "@/lib/pr";
import { createExerciseSchema, updateWeightStepSchema } from "@/lib/validation";
import { makeExerciseDeps } from "../prisma-adapter";
import * as uc from "../use-cases";
import type { Exercise, ExerciseHistorySet, ExerciseListItem, ExerciseStats } from "../model";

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

export async function getWeightSteps(
  db: PrismaClient,
  userId: string,
  exerciseIds: string[]
): Promise<Record<string, WeightStep>> {
  return uc.getWeightSteps(makeExerciseDeps(db), userId, exerciseIds);
}

export async function setWeightStepForUser(
  db: PrismaClient,
  userId: string,
  exerciseId: string,
  input: unknown
): Promise<WeightStep> {
  return uc.setWeightStep(makeExerciseDeps(db), userId, exerciseId, updateWeightStepSchema.parse(input));
}

export async function getExerciseHistory(db: PrismaClient, userId: string, exerciseId: string): Promise<ExerciseHistorySet[]> {
  return makeExerciseDeps(db).log.history(userId, exerciseId);
}

export async function getExercisePr(db: PrismaClient, userId: string, exerciseId: string): Promise<PrRecord | null> {
  return makeExerciseDeps(db).log.pr(userId, exerciseId);
}
