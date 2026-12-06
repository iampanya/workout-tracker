// Dashboard use cases: fn(deps, userId, ...). `today` is YYYY-MM-DD in TIME_ZONE (the caller
// passes getTodayString()), so tests pin the day without touching the clock.

import type { SessionPr } from "@/lib/sessions/model";
import { overviewFromSessionDays, overviewWindow, type OverviewStats, type TopPr } from "./model";
import type { DashboardDeps } from "./ports";

// Streak, this week's session count and this week's working-set volume. The volume query runs
// only when the week has sessions.
export async function getOverviewStats(deps: DashboardDeps, userId: string, today: string): Promise<OverviewStats> {
  const window = overviewWindow(today);
  const days = await deps.dashboard.completedSessionDays(userId, window.from, window.to);
  const { streakDays, sessionsThisWeek, weekSessionIds } = overviewFromSessionDays(days, today);
  const volumeThisWeekKg =
    weekSessionIds.length > 0 ? await deps.dashboard.workingVolumeKg(userId, weekSessionIds) : 0;
  return { streakDays, sessionsThisWeek, volumeThisWeekKg };
}

export async function listTopPrs(deps: DashboardDeps, userId: string, limit = 6): Promise<TopPr[]> {
  return deps.dashboard.topPrs(userId, limit);
}

// PRs set during the most recently finished session (see getSessionPrs for what counts).
export async function listPrsFromLastCompletedSession(deps: DashboardDeps, userId: string): Promise<SessionPr[]> {
  const sessionId = await deps.dashboard.lastCompletedSessionId(userId);
  if (!sessionId) return [];
  return deps.dashboard.sessionPrs(userId, sessionId);
}
