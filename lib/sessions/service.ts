// Strangler wrappers (refactor phase 2): the old service API, now parse + use case over the
// Prisma adapter. Removed once every caller uses lib/sessions/use-cases.ts via lib/composition.
import type { PrismaClient } from "@prisma/client";
import {
  startSessionSchema,
  logSetSchema,
  updateSetSchema,
  updateSessionNotesSchema,
} from "@/lib/validation";
import type { PrRecord } from "@/lib/pr";
import type { LastSession } from "./last-session";
import type { SessionExercise as SessionExerciseEntity, SessionPr as SessionPrEntity, SetEntry, WorkoutSession } from "./model";
import { makeSessionDeps } from "./prisma-adapter";
import * as uc from "./use-cases";

export type Session = WorkoutSession;
export type SessionExercise = SessionExerciseEntity;
export type SetRow = SetEntry;
export type SessionPr = SessionPrEntity;

export async function startSessionForUser(db: PrismaClient, userId: string, input: unknown): Promise<Session> {
  return uc.startSession(makeSessionDeps(db), userId, startSessionSchema.parse(input));
}

export async function addExerciseToSessionForUser(
  db: PrismaClient,
  userId: string,
  sessionId: string,
  exerciseId: string
): Promise<SessionExercise> {
  return uc.addExercise(makeSessionDeps(db), userId, sessionId, exerciseId);
}

export async function removeExerciseFromSessionForUser(db: PrismaClient, userId: string, sessionExerciseId: string) {
  return uc.removeExercise(makeSessionDeps(db), userId, sessionExerciseId);
}

export async function getPriorPr(db: PrismaClient, userId: string, exerciseId: string): Promise<PrRecord | null> {
  return makeSessionDeps(db).history.priorPr(userId, exerciseId);
}

export async function getPriorPrs(db: PrismaClient, userId: string, exerciseIds: string[]): Promise<Record<string, PrRecord>> {
  return makeSessionDeps(db).history.priorPrs(userId, exerciseIds);
}

export async function logSetForUser(db: PrismaClient, userId: string, input: unknown) {
  return uc.logSet(makeSessionDeps(db), userId, logSetSchema.parse(input));
}

export async function updateSetForUser(db: PrismaClient, userId: string, setId: string, input: unknown) {
  return uc.updateSet(makeSessionDeps(db), userId, setId, updateSetSchema.parse(input));
}

export async function deleteSetForUser(db: PrismaClient, userId: string, setId: string) {
  return uc.deleteSet(makeSessionDeps(db), userId, setId);
}

export async function finishSessionForUser(db: PrismaClient, userId: string, sessionId: string) {
  return uc.finishSession(makeSessionDeps(db), userId, sessionId);
}

export async function discardSessionForUser(db: PrismaClient, userId: string, sessionId: string) {
  return uc.discardSession(makeSessionDeps(db), userId, sessionId);
}

export async function getRecentSessionSets(
  db: PrismaClient,
  userId: string,
  exerciseIds: string[],
  excludeSessionId: string
): Promise<Record<string, LastSession[]>> {
  return makeSessionDeps(db).history.recentSessionSets(userId, exerciseIds, excludeSessionId);
}

export async function updateSessionNotesForUser(db: PrismaClient, userId: string, sessionId: string, input: unknown) {
  return uc.updateNotes(makeSessionDeps(db), userId, sessionId, updateSessionNotesSchema.parse(input));
}

export async function getSessionPrs(db: PrismaClient, userId: string, sessionId: string): Promise<SessionPr[]> {
  return uc.getSessionPrs(makeSessionDeps(db), userId, sessionId);
}
