import type { PrismaClient } from "@prisma/client";
import { getTodayString } from "@/lib/date";
import type { InProgressSession, SessionPr } from "@/lib/sessions/model";
import { makeSessionDeps } from "@/lib/sessions/prisma-adapter";
import { listInProgressSessions as listInProgressSessionsUseCase } from "@/lib/sessions/use-cases";
import type { OverviewStats, TopPr } from "./model";
import { makeDashboardDeps } from "./prisma-adapter";
import * as useCases from "./use-cases";

export type { InProgressSession, OverviewStats, SessionPr, TopPr };

// Strangler: delegates to the use cases until callers move to deps.dashboard / deps.sessions.
export async function listInProgressSessions(db: PrismaClient, userId: string): Promise<InProgressSession[]> {
  return listInProgressSessionsUseCase(makeSessionDeps(db), userId);
}

export async function getOverviewStats(
  db: PrismaClient,
  userId: string,
  todayStr: string = getTodayString()
): Promise<OverviewStats> {
  return useCases.getOverviewStats(makeDashboardDeps(db), userId, todayStr);
}

export async function listTopPrs(db: PrismaClient, userId: string, limit = 6): Promise<TopPr[]> {
  return useCases.listTopPrs(makeDashboardDeps(db), userId, limit);
}

export async function listPrsFromLastCompletedSession(db: PrismaClient, userId: string): Promise<SessionPr[]> {
  return useCases.listPrsFromLastCompletedSession(makeDashboardDeps(db), userId);
}
