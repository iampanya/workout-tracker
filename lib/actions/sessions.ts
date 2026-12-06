"use server";

import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import { deps } from "@/lib/composition";
import {
  logSetSchema,
  startSessionSchema,
  updateSessionNotesSchema,
  updateSetSchema,
} from "@/lib/validation";
import {
  addExerciseWithContext,
  deleteSet as deleteSetUseCase,
  discardSession as discardSessionUseCase,
  finishSession as finishSessionUseCase,
  logSet as logSetUseCase,
  removeExercise,
  startSession as startSessionUseCase,
  updateNotes,
  updateSet as updateSetUseCase,
} from "@/lib/sessions/use-cases";

// Controllers: authenticate, parse the input, run the use case, refresh what changed.

export async function startSession(input: unknown) {
  const userId = await requireUserId();
  const session = await startSessionUseCase(deps.sessions, userId, startSessionSchema.parse(input));
  // The (app) layout reads the in-progress session for the Resume links, so refresh it too.
  revalidatePath("/", "layout");
  revalidatePath("/dashboard");
  return session;
}

export async function addExerciseToSession(sessionId: string, exerciseId: string) {
  const userId = await requireUserId();
  return addExerciseWithContext(deps.sessions, userId, sessionId, exerciseId);
}

export async function removeExerciseFromSession(sessionExerciseId: string) {
  const userId = await requireUserId();
  await removeExercise(deps.sessions, userId, sessionExerciseId);
}

export async function logSet(input: unknown) {
  const userId = await requireUserId();
  return logSetUseCase(deps.sessions, userId, logSetSchema.parse(input));
}

export async function updateSet(setId: string, input: unknown) {
  const userId = await requireUserId();
  return updateSetUseCase(deps.sessions, userId, setId, updateSetSchema.parse(input));
}

export async function deleteSet(setId: string) {
  const userId = await requireUserId();
  await deleteSetUseCase(deps.sessions, userId, setId);
}

export async function updateSessionNotes(sessionId: string, notes: string) {
  const userId = await requireUserId();
  await updateNotes(deps.sessions, userId, sessionId, updateSessionNotesSchema.parse({ notes }));
  revalidatePath(`/history/${sessionId}`);
}

export async function finishSession(sessionId: string) {
  const userId = await requireUserId();
  await finishSessionUseCase(deps.sessions, userId, sessionId);
  // The (app) layout reads the in-progress session for the Resume links, so refresh it too.
  revalidatePath("/", "layout");
  revalidatePath("/dashboard");
  revalidatePath("/history");
}

export async function discardSession(sessionId: string) {
  const userId = await requireUserId();
  await discardSessionUseCase(deps.sessions, userId, sessionId);
  // The (app) layout reads the in-progress session for the Resume links, so refresh it too.
  revalidatePath("/", "layout");
  revalidatePath("/dashboard");
}

// Deletes a completed workout from History (same cascade as discard).
export async function deleteCompletedSession(sessionId: string) {
  const userId = await requireUserId();
  await discardSessionUseCase(deps.sessions, userId, sessionId);
  revalidatePath("/history");
  revalidatePath("/dashboard");
}
