// Dashboard read domain: the rules behind the overview stats. Pure — use cases and their unit
// tests depend on this, never on the database.

import { addDays, getWeekEnd, getWeekStart } from "@/lib/date";
import type { PrRecord } from "@/lib/pr";
import { computeStreakDays } from "./streak";

// How far back completed sessions are loaded to count the streak.
export const STREAK_LOOKBACK_DAYS = 90;

export type OverviewStats = {
  streakDays: number;
  sessionsThisWeek: number;
  volumeThisWeekKg: number;
};

export type TopPr = { exerciseId: string; exerciseName: string } & PrRecord;

export type SessionDay = { id: string; date: string };

// The date range (YYYY-MM-DD, inclusive) of completed sessions the overview needs.
export function overviewWindow(today: string): { from: string; to: string } {
  return { from: addDays(today, -STREAK_LOOKBACK_DAYS), to: today };
}

// Streak and this week's sessions (Monday–Sunday) from the completed sessions in the overview
// window. `weekSessionIds` are the ones whose volume counts toward this week.
export function overviewFromSessionDays(
  days: readonly SessionDay[],
  today: string
): { streakDays: number; sessionsThisWeek: number; weekSessionIds: string[] } {
  const weekStart = getWeekStart(today);
  const weekEnd = getWeekEnd(today);
  const weekSessionIds = days.filter((d) => d.date >= weekStart && d.date <= weekEnd).map((d) => d.id);
  return {
    streakDays: computeStreakDays(
      days.map((d) => d.date),
      today
    ),
    sessionsThisWeek: weekSessionIds.length,
    weekSessionIds,
  };
}
