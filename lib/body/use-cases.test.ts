import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { sampleScan } from "./testing/fixtures";
import { BODY_ERRORS, FUTURE_SLACK_MS } from "./model";
import { makeFakeBodyDeps } from "./testing/fake";
import {
  deleteBodyScan,
  getBodyOverview,
  getBodyScan,
  getLatestBodySummary,
  importBodyScans,
  saveManualBodyScan,
} from "./use-cases";

const file = (...scans: ReturnType<typeof sampleScan>[]) => ({ version: 1 as const, source: "arboleaf", scans });

function setup() {
  const deps = makeFakeBodyDeps();
  deps.state.now = new Date("2026-11-01T03:00:00Z");
  return { deps, owner: randomUUID(), intruder: randomUUID() };
}

describe("saveManualBodyScan", () => {
  it("derives fat mass and returns the new scan's id", async () => {
    const { deps, owner } = setup();
    const id = await saveManualBodyScan(deps, owner, {
      measured_at: "2026-11-01T09:00:00+07:00",
      weight_kg: 80,
      body_fat_pct: 25,
    });
    expect(await getBodyScan(deps, owner, id)).toMatchObject({ source: "manual", body_fat_kg: 20 });
  });

  it("rejects a time past the clock's slack, accepting one within it", async () => {
    const { deps, owner } = setup();
    const at = (ms: number) => new Date(deps.state.now.getTime() + ms).toISOString();
    await expect(
      saveManualBodyScan(deps, owner, { measured_at: at(FUTURE_SLACK_MS + 1000), weight_kg: 80 })
    ).rejects.toMatchObject({ code: "futureTime", message: BODY_ERRORS.futureTime });
    await expect(saveManualBodyScan(deps, owner, { measured_at: at(FUTURE_SLACK_MS), weight_kg: 80 })).resolves.toEqual(
      expect.any(String)
    );
    expect(deps.state.scans).toHaveLength(1);
  });

  it("a malformed scanId is notFound without touching storage", async () => {
    const { deps, owner } = setup();
    await expect(
      saveManualBodyScan(deps, owner, { measured_at: "2026-10-01T09:00:00+07:00", weight_kg: 80 }, "not-a-uuid")
    ).rejects.toMatchObject({ code: "notFound" });
    expect(deps.state.scans).toEqual([]);
  });

  it("turns repository rejections into translatable codes", async () => {
    const { deps, owner, intruder } = setup();
    const cmd = { measured_at: "2026-10-01T09:00:00+07:00", weight_kg: 80 };
    const id = await saveManualBodyScan(deps, owner, cmd);
    await expect(saveManualBodyScan(deps, owner, cmd)).rejects.toMatchObject({
      name: "BodyManualError",
      code: "duplicateTime",
      message: BODY_ERRORS.duplicateTime,
    });
    await expect(saveManualBodyScan(deps, intruder, cmd, id)).rejects.toMatchObject({
      code: "notFound",
      message: BODY_ERRORS.notEditable,
    });
  });
});

describe("scans", () => {
  it("imports a parsed file and reports replacements", async () => {
    const { deps, owner } = setup();
    expect(await importBodyScans(deps, owner, file(sampleScan()))).toEqual({ imported: 1, replaced: 0 });
    expect(await importBodyScans(deps, owner, file(sampleScan({ weight_kg: 79 })))).toEqual({
      imported: 1,
      replaced: 1,
    });
  });

  it("deleting a missing, malformed or someone else's scan throws", async () => {
    const { deps, owner, intruder } = setup();
    await importBodyScans(deps, owner, file(sampleScan()));
    const [scan] = deps.state.scans;
    await expect(deleteBodyScan(deps, intruder, scan.id)).rejects.toThrow(BODY_ERRORS.scanNotFound);
    await expect(deleteBodyScan(deps, owner, "not-a-uuid")).rejects.toThrow(BODY_ERRORS.scanNotFound);
    await deleteBodyScan(deps, owner, scan.id);
    expect(deps.state.scans).toEqual([]);
  });

  it("a malformed id reads as null", async () => {
    const { deps, owner } = setup();
    expect(await getBodyScan(deps, owner, "not-a-uuid")).toBeNull();
  });

  it("summarizes the latest scan and the one before it", async () => {
    const { deps, owner } = setup();
    expect(await getLatestBodySummary(deps, owner)).toBeNull();
    await importBodyScans(deps, owner, file(sampleScan({ measured_at: "2026-10-01T07:00:00+07:00", weight_kg: 82 })));
    expect(await getLatestBodySummary(deps, owner)).toMatchObject({ latest: { weight_kg: 82 }, previous: null });
    await importBodyScans(deps, owner, file(sampleScan()));
    expect(await getLatestBodySummary(deps, owner)).toMatchObject({
      latest: { weight_kg: 80 },
      previous: { weight_kg: 82 },
    });
  });
});

describe("getBodyOverview", () => {
  it("loads scans, goals and the 28-day training window ending today", async () => {
    const { deps, owner } = setup();
    await importBodyScans(deps, owner, file(sampleScan()));
    await deps.goals.replace(owner, [{ metric: "weight_kg", target: 75 }]);
    deps.state.setCounts.set(owner, [{ muscle_group: "Chest", sets: 12 }]);

    const overview = await getBodyOverview(deps, owner, "2026-11-28");
    expect(overview.scans.map((s) => s.weight_kg)).toEqual([80]);
    expect(overview.goals).toEqual([{ metric: "weight_kg", target: 75, start_value: 80 }]);
    expect(overview.setCounts).toEqual([{ muscle_group: "Chest", sets: 12 }]);
    expect(deps.state.volumeWindows).toEqual([{ userId: owner, from: "2026-11-01", to: "2026-11-28" }]);
  });
});
