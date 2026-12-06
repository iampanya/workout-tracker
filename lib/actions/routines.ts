"use server";

import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import { deps } from "@/lib/composition";
import {
  addRoutineExerciseSchema,
  createRoutineSchema,
  updateRoutineRepRangeSchema,
  updateRoutineTargetSetsSchema,
} from "@/lib/validation";
import {
  addExercise,
  createRoutine as createRoutineUseCase,
  deleteRoutine as deleteRoutineUseCase,
  moveExercise,
  removeExercise,
  updateRepRange,
  updateTargetSets,
} from "@/lib/routines/use-cases";
import type { RepRange } from "@/lib/routines/rep-range";

export async function createRoutine(input: unknown) {
  const userId = await requireUserId();
  const routine = await createRoutineUseCase(deps.routines, userId, createRoutineSchema.parse(input));
  revalidatePath("/routines");
  return routine;
}

export async function deleteRoutine(routineId: string) {
  const userId = await requireUserId();
  await deleteRoutineUseCase(deps.routines, userId, routineId);
  revalidatePath("/routines");
}

export async function addExerciseToRoutine(input: unknown) {
  const userId = await requireUserId();
  const cmd = addRoutineExerciseSchema.omit({ position: true }).parse(input);
  const result = await addExercise(deps.routines, userId, cmd);
  revalidatePath(`/routines/${cmd.routineId}`);
  return result;
}

export async function removeRoutineExercise(routineExerciseId: string, routineId: string) {
  const userId = await requireUserId();
  await removeExercise(deps.routines, userId, routineExerciseId);
  revalidatePath(`/routines/${routineId}`);
}

export async function moveRoutineExercise(
  routineExerciseId: string,
  routineId: string,
  direction: "up" | "down"
) {
  const userId = await requireUserId();
  await moveExercise(deps.routines, userId, routineExerciseId, direction);
  revalidatePath(`/routines/${routineId}`);
}

export async function updateRoutineExerciseTargetSets(
  routineExerciseId: string,
  routineId: string,
  targetSets: number | null
) {
  const userId = await requireUserId();
  const cmd = updateRoutineTargetSetsSchema.parse({ targetSets });
  await updateTargetSets(deps.routines, userId, routineExerciseId, cmd);
  revalidatePath(`/routines/${routineId}`);
}

export async function updateRoutineExerciseRepRange(
  routineExerciseId: string,
  routineId: string,
  repRange: RepRange | null
) {
  const userId = await requireUserId();
  const cmd = updateRoutineRepRangeSchema.parse({ repRange });
  await updateRepRange(deps.routines, userId, routineExerciseId, cmd);
  revalidatePath(`/routines/${routineId}`);
}
