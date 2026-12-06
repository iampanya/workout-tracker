// What the dashboard use cases read. Query side only (CQRS-lite): methods return the shapes the
// overview needs. Every method takes the caller's userId and the implementation MUST scope to it
// — prisma-adapter.test.ts proves the isolation against the database.

import type { SessionPr } from "@/lib/sessions/model";
import type { SessionDay, TopPr } from "./model";

export interface DashboardReadModel {
  // Completed sessions dated from..to (inclusive, YYYY-MM-DD), newest first.
  completedSessionDays(userId: string, from: string, to: string): Promise<SessionDay[]>;
  // Working-set volume (kg × reps) of the given sessions; sessions not the caller's count 0.
  workingVolumeKg(userId: string, sessionIds: string[]): Promise<number>;
  // All-time top lifts (exercise_prs view), heaviest first, then most reps.
  topPrs(userId: string, limit: number): Promise<TopPr[]>;
  // The most recently finished session, or null.
  lastCompletedSessionId(userId: string): Promise<string | null>;
  // PRs set in a session (owned by the sessions domain — see getSessionPrs).
  sessionPrs(userId: string, sessionId: string): Promise<SessionPr[]>;
}

export type DashboardDeps = { dashboard: DashboardReadModel };
