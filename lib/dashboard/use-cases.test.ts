import { describe, it, expect } from "vitest";
import type { SessionDay, TopPr } from "./model";
import type { DashboardReadModel } from "./ports";
import { getOverviewStats, listPrsFromLastCompletedSession, listTopPrs } from "./use-cases";

const userId = "user-1";
// 2026-11-25 is a Wednesday; its week runs Mon 23 – Sun 29.
const today = "2026-11-25";

// Stub read model that records its calls; the SQL itself is covered by prisma-adapter.test.ts.
function stub(data: { days?: SessionDay[]; volume?: number; lastId?: string | null; topPrs?: TopPr[] } = {}) {
  const calls: { method: string; args: unknown[] }[] = [];
  const record =
    <T>(method: string, result: T) =>
    async (...args: unknown[]) => {
      calls.push({ method, args });
      return result;
    };
  const dashboard: DashboardReadModel = {
    completedSessionDays: record("completedSessionDays", data.days ?? []),
    workingVolumeKg: record("workingVolumeKg", data.volume ?? 0),
    topPrs: record("topPrs", data.topPrs ?? []),
    lastCompletedSessionId: record("lastCompletedSessionId", data.lastId ?? null),
    sessionPrs: record("sessionPrs", [{ exerciseId: "e1", exerciseName: "Bench", weightKg: 100, reps: 5 }]),
  };
  return { deps: { dashboard }, calls };
}

describe("getOverviewStats", () => {
  it("loads the 90-day lookback ending today", async () => {
    const { deps, calls } = stub();
    await getOverviewStats(deps, userId, today);
    expect(calls[0]).toEqual({ method: "completedSessionDays", args: [userId, "2026-08-27", today] });
  });

  it("skips the volume query when the week has no sessions", async () => {
    const { deps, calls } = stub({ days: [{ id: "old", date: "2026-11-20" }] });
    expect(await getOverviewStats(deps, userId, today)).toEqual({
      streakDays: 0,
      sessionsThisWeek: 0,
      volumeThisWeekKg: 0,
    });
    expect(calls.map((c) => c.method)).toEqual(["completedSessionDays"]);
  });

  it("sums volume over this week's sessions only", async () => {
    const { deps, calls } = stub({
      days: [
        { id: "wed", date: today },
        { id: "tue", date: "2026-11-24" },
        { id: "last-week", date: "2026-11-22" },
      ],
      volume: 1250,
    });
    expect(await getOverviewStats(deps, userId, today)).toEqual({
      streakDays: 2,
      sessionsThisWeek: 2,
      volumeThisWeekKg: 1250,
    });
    expect(calls[1]).toEqual({ method: "workingVolumeKg", args: [userId, ["wed", "tue"]] });
  });
});

describe("listTopPrs", () => {
  it("asks for six by default", async () => {
    const { deps, calls } = stub();
    await listTopPrs(deps, userId);
    expect(calls).toEqual([{ method: "topPrs", args: [userId, 6] }]);
  });
});

describe("listPrsFromLastCompletedSession", () => {
  it("is empty without asking for PRs when nothing was ever finished", async () => {
    const { deps, calls } = stub({ lastId: null });
    expect(await listPrsFromLastCompletedSession(deps, userId)).toEqual([]);
    expect(calls.map((c) => c.method)).toEqual(["lastCompletedSessionId"]);
  });

  it("returns the PRs of the last finished session", async () => {
    const { deps, calls } = stub({ lastId: "s9" });
    expect(await listPrsFromLastCompletedSession(deps, userId)).toHaveLength(1);
    expect(calls[1]).toEqual({ method: "sessionPrs", args: [userId, "s9"] });
  });
});
