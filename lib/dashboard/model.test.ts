import { describe, it, expect } from "vitest";
import { STREAK_LOOKBACK_DAYS, overviewFromSessionDays, overviewWindow } from "./model";

// 2026-11-25 is a Wednesday; its week runs Mon 23 – Sun 29.
const today = "2026-11-25";

describe("overviewWindow", () => {
  it(`looks back ${STREAK_LOOKBACK_DAYS} days, today included`, () => {
    expect(overviewWindow(today)).toEqual({ from: "2026-08-27", to: today });
  });
});

describe("overviewFromSessionDays", () => {
  it("is all zero with no sessions", () => {
    expect(overviewFromSessionDays([], today)).toEqual({ streakDays: 0, sessionsThisWeek: 0, weekSessionIds: [] });
  });

  it("keeps the streak when today isn't logged yet", () => {
    const days = [
      { id: "a", date: "2026-11-24" },
      { id: "b", date: "2026-11-23" },
      { id: "c", date: "2026-11-21" },
    ];
    expect(overviewFromSessionDays(days, today).streakDays).toBe(2);
  });

  it("counts only Monday–Sunday sessions toward this week", () => {
    const days = [
      { id: "sun-before", date: "2026-11-22" },
      { id: "mon", date: "2026-11-23" },
      { id: "today", date: today },
    ];
    const overview = overviewFromSessionDays(days, today);
    expect(overview.sessionsThisWeek).toBe(2);
    expect(overview.weekSessionIds).toEqual(["mon", "today"]);
  });

  it("counts two sessions on one day as one streak day but two sessions", () => {
    const days = [
      { id: "a", date: today },
      { id: "b", date: today },
    ];
    expect(overviewFromSessionDays(days, today)).toMatchObject({ streakDays: 1, sessionsThisWeek: 2 });
  });
});
