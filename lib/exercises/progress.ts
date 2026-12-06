// Transitional wrapper (refactor phase 4) over the exercise history read model.
import type { PrismaClient } from "@prisma/client";
import type { PrRecord } from "@/lib/pr";
import { makeExerciseDeps } from "./prisma-adapter";
import type { ExerciseHistorySet } from "./model";

export type { ExerciseHistorySet };

export async function getExerciseHistory(db: PrismaClient, userId: string, exerciseId: string): Promise<ExerciseHistorySet[]> {
  return makeExerciseDeps(db).log.history(userId, exerciseId);
}

export async function getExercisePr(db: PrismaClient, userId: string, exerciseId: string): Promise<PrRecord | null> {
  return makeExerciseDeps(db).log.pr(userId, exerciseId);
}
