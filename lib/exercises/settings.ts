// Transitional wrapper (refactor phase 4) over the weight-step use cases.
import type { PrismaClient } from "@prisma/client";
import type { WeightStep } from "@/lib/insights/progression";
import { updateWeightStepSchema } from "@/lib/validation";
import { makeExerciseDeps } from "./prisma-adapter";
import * as uc from "./use-cases";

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
