// Shared contract for the BodyScanRepository + BodyGoalRepository implementations. The same cases
// run against the in-memory fake (fake.contract.test.ts, npm test) and the Prisma adapter
// (prisma-adapter.test.ts, test:db), so the fake can't drift from real behavior — and every
// method is checked for per-user isolation, which is the adapter's job (there is no RLS).

import { describe, it, expect } from "vitest";
import { sampleScan } from "./testing/fixtures";
import { deriveManualMetrics } from "./manual";
import type { BodyDeps } from "./ports";

export type BodyContractHarness = {
  deps: Pick<BodyDeps, "scans" | "goals">;
  newUser(): Promise<string>;
};

const manualMetrics = (weight_kg: number, body_fat_pct?: number) =>
  deriveManualMetrics({ measured_at: "2026-10-18T07:30:00+07:00", weight_kg, body_fat_pct });

export function describeBodyRepositoryContract(label: string, makeHarness: () => Promise<BodyContractHarness>) {
  describe(`body repositories contract (${label})`, () => {
    async function setup() {
      const h = await makeHarness();
      const owner = await h.newUser();
      const intruder = await h.newUser();
      return { owner, intruder, scans: h.deps.scans, goals: h.deps.goals };
    }

    it("upserts scans by time: lists oldest first, and a re-import replaces every value", async () => {
      const { scans, owner } = await setup();
      const later = sampleScan();
      const earlier = sampleScan({ measured_at: "2026-10-11T06:30:00+07:00", weight_kg: 81.2 });
      expect(await scans.upsertMany(owner, "arboleaf", [later, earlier])).toEqual({ imported: 2, replaced: 0 });

      const listed = await scans.list(owner);
      expect(listed.map((s) => s.weight_kg)).toEqual([81.2, 80]);
      expect(listed[1]).toMatchObject({ source: "arboleaf", body_fat_pct: 22, scan_date: "2026-10-18" });
      expect(listed[1].segments?.trunk?.lean_kg).toBe(28);

      const partial = { ...later, body_fat_pct: undefined, segments: undefined, weight_kg: 79.5 };
      expect(await scans.upsertMany(owner, "arboleaf", [partial])).toEqual({
        imported: 1,
        replaced: 1,
      });
      const [, replaced] = await scans.list(owner);
      expect(replaced).toMatchObject({ id: listed[1].id, weight_kg: 79.5, body_fat_pct: null, segments: null });
    });

    it("dates a scan by its day in the app's time zone", async () => {
      const { scans, owner } = await setup();
      await scans.upsertMany(owner, "arboleaf", [sampleScan({ measured_at: "2026-10-18T05:30:00+07:00" })]);
      const [scan] = await scans.list(owner);
      expect(scan).toMatchObject({ measured_at: "2026-10-17T22:30:00.000Z", scan_date: "2026-10-18" });
    });

    it("returns the newest scan first, at most two", async () => {
      const { scans, owner } = await setup();
      expect(await scans.latestTwo(owner)).toEqual([]);
      await scans.upsertMany(owner, "arboleaf", [
        sampleScan({ measured_at: "2026-10-01T07:00:00+07:00", weight_kg: 82 }),
        sampleScan({ measured_at: "2026-10-08T07:00:00+07:00", weight_kg: 81 }),
        sampleScan({ measured_at: "2026-10-15T07:00:00+07:00", weight_kg: 80 }),
      ]);
      expect((await scans.latestTwo(owner)).map((s) => s.weight_kg)).toEqual([80, 81]);
    });

    it("creates and edits manual scans, rejecting a time another scan has", async () => {
      const { scans, owner } = await setup();
      const at = new Date("2026-10-18T00:30:00Z");
      const created = await scans.saveManual(owner, at, manualMetrics(80, 22));
      if (!("id" in created)) throw new Error("expected a created scan");
      expect(await scans.find(owner, created.id)).toMatchObject({
        source: "manual",
        weight_kg: 80,
        body_fat_kg: 17.6,
        segments: null,
        report: null,
      });

      expect(await scans.saveManual(owner, at, manualMetrics(81))).toEqual({ error: "duplicateTime" });
      // Its own time is not a clash; an edit replaces every value.
      expect(await scans.saveManual(owner, at, manualMetrics(79), created.id)).toEqual({ id: created.id });
      expect(await scans.find(owner, created.id)).toMatchObject({ weight_kg: 79, body_fat_pct: null, body_fat_kg: null });

      await scans.upsertMany(owner, "arboleaf", [sampleScan({ measured_at: "2026-10-19T07:30:00+07:00" })]);
      expect(await scans.saveManual(owner, new Date("2026-10-19T00:30:00Z"), manualMetrics(79), created.id)).toEqual({
        error: "duplicateTime",
      });
    });

    it("never edits an imported scan", async () => {
      const { scans, owner } = await setup();
      await scans.upsertMany(owner, "arboleaf", [sampleScan()]);
      const [imported] = await scans.list(owner);
      expect(await scans.saveManual(owner, new Date("2026-10-20T00:00:00Z"), manualMetrics(70), imported.id)).toEqual({
        error: "notFound",
      });
      expect((await scans.find(owner, imported.id))?.weight_kg).toBe(80);
    });

    it("isolation: never reads, edits or deletes another user's scan, and times don't collide", async () => {
      const { scans, owner, intruder } = await setup();
      const at = new Date("2026-10-18T00:30:00Z");
      const mine = await scans.saveManual(owner, at, manualMetrics(80));
      if (!("id" in mine)) throw new Error("expected a created scan");

      expect(await scans.list(intruder)).toEqual([]);
      expect(await scans.latestTwo(intruder)).toEqual([]);
      expect(await scans.find(intruder, mine.id)).toBeNull();
      expect(await scans.saveManual(intruder, new Date("2026-10-21T00:00:00Z"), manualMetrics(50), mine.id)).toEqual({
        error: "notFound",
      });
      expect(await scans.delete(intruder, mine.id)).toBe(false);

      // The same time is free for another user, by import or by hand.
      expect(await scans.upsertMany(intruder, "arboleaf", [sampleScan({ measured_at: at.toISOString() })])).toEqual({
        imported: 1,
        replaced: 0,
      });
      expect((await scans.find(owner, mine.id))?.weight_kg).toBe(80);

      expect(await scans.delete(owner, mine.id)).toBe(true);
      expect(await scans.list(owner)).toEqual([]);
      expect(await scans.list(intruder)).toHaveLength(1);
    });

    it("replaces goals: new ones start from the latest scan, existing ones keep their start", async () => {
      const { scans, goals, owner } = await setup();
      await scans.upsertMany(owner, "arboleaf", [
        sampleScan({ measured_at: "2026-10-01T07:00:00+07:00", weight_kg: 82 }),
        sampleScan(),
      ]);
      expect(
        await goals.replace(owner, [
          { metric: "body_fat_pct", target: 18 },
          { metric: "weight_kg", target: 75 },
        ])
      ).toEqual([
        { metric: "weight_kg", target: 75, start_value: 80 },
        { metric: "body_fat_pct", target: 18, start_value: 22 },
      ]);

      await scans.upsertMany(owner, "arboleaf", [sampleScan({ measured_at: "2026-10-25T07:00:00+07:00", weight_kg: 78 })]);
      expect(await goals.replace(owner, [{ metric: "weight_kg", target: 74 }])).toEqual([
        { metric: "weight_kg", target: 74, start_value: 80 },
      ]);
      expect(await goals.list(owner)).toEqual([{ metric: "weight_kg", target: 74, start_value: 80 }]);
    });

    it("rejects a goal with no baseline, leaving the goals as they were", async () => {
      const { scans, goals, owner } = await setup();
      await expect(goals.replace(owner, [{ metric: "weight_kg", target: 75 }])).rejects.toThrow("No scan with weight_kg");

      await scans.upsertMany(owner, "arboleaf", [sampleScan({ skeletal_muscle_kg: null })]);
      await goals.replace(owner, [{ metric: "weight_kg", target: 75 }]);
      await expect(goals.replace(owner, [{ metric: "skeletal_muscle_kg", target: 36 }])).rejects.toThrow(
        "No scan with skeletal_muscle_kg"
      );
      expect(await goals.list(owner)).toEqual([{ metric: "weight_kg", target: 75, start_value: 80 }]);
    });

    it("isolation: goals are per user", async () => {
      const { scans, goals, owner, intruder } = await setup();
      await scans.upsertMany(owner, "arboleaf", [sampleScan()]);
      await goals.replace(owner, [{ metric: "weight_kg", target: 75 }]);

      expect(await goals.list(intruder)).toEqual([]);
      // The intruder has no scan, so their goal can't borrow the owner's baseline.
      await expect(goals.replace(intruder, [{ metric: "weight_kg", target: 60 }])).rejects.toThrow();
      await goals.replace(intruder, []);
      expect(await goals.list(owner)).toEqual([{ metric: "weight_kg", target: 75, start_value: 80 }]);
    });
  });
}
