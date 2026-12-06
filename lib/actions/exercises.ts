"use server";

import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import { deps } from "@/lib/composition";
import { createExerciseSchema, updateWeightStepSchema } from "@/lib/validation";
import {
  archiveExercise as archiveExerciseUseCase,
  createCustomExercise as createCustomExerciseUseCase,
  setWeightStep,
} from "@/lib/exercises/use-cases";

export async function createCustomExercise(input: unknown) {
  const userId = await requireUserId();
  const result = await createCustomExerciseUseCase(deps.exercises, userId, createExerciseSchema.parse(input));
  revalidatePath("/exercises");
  return result;
}

export async function archiveExercise(exerciseId: string) {
  const userId = await requireUserId();
  await archiveExerciseUseCase(deps.exercises, userId, exerciseId);
  revalidatePath("/exercises");
}

export async function setExerciseWeightStep(exerciseId: string, weightStepKg: number | null) {
  const userId = await requireUserId();
  const cmd = updateWeightStepSchema.parse({ weightStepKg });
  const step = await setWeightStep(deps.exercises, userId, exerciseId, cmd);
  revalidatePath(`/exercises/${exerciseId}`);
  return step;
}
