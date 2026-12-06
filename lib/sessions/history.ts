import type { PrismaClient } from "@prisma/client";
import {
  sessionDisplayName,
  type CompletedSession,
  type CompletedSessionListItem,
  type PreviousSessionComparison,
  type SessionDetail,
  type SessionListStats,
} from "./model";
import { makeSessionDeps } from "./prisma-adapter";
import * as useCases from "./use-cases";

export type {
  CompletedSession,
  CompletedSessionListItem,
  PreviousSessionComparison,
  SessionDetail,
  SessionListStats,
};
export { sessionDisplayName };

// Strangler: delegates to the use cases until callers move to deps.sessions.
export async function listCompletedSessions(
  db: PrismaClient,
  userId: string,
  options: { take?: number; skip?: number } = {}
): Promise<CompletedSessionListItem[]> {
  return useCases.listCompletedSessions(makeSessionDeps(db), userId, options);
}

export async function getSessionDetail(db: PrismaClient, userId: string, sessionId: string): Promise<SessionDetail> {
  return useCases.getSessionDetail(makeSessionDeps(db), userId, sessionId);
}

export async function getPreviousRoutineSession(
  db: PrismaClient,
  userId: string,
  sessionId: string
): Promise<PreviousSessionComparison | null> {
  return useCases.getPreviousRoutineSession(makeSessionDeps(db), userId, sessionId);
}
