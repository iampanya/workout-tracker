// Strangler wrappers (refactor phase 2) — see lib/sessions/use-cases.ts.
import type { PrismaClient } from "@prisma/client";
import { makeSessionDeps } from "./prisma-adapter";
import * as uc from "./use-cases";

export function getLoggingView(db: PrismaClient, userId: string, sessionId: string) {
  return uc.getLoggingView(makeSessionDeps(db), userId, sessionId);
}

export function addExerciseToSessionWithContext(
  db: PrismaClient,
  userId: string,
  sessionId: string,
  exerciseId: string
) {
  return uc.addExerciseWithContext(makeSessionDeps(db), userId, sessionId, exerciseId);
}
