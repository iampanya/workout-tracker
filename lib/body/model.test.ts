import { describe, it, expect } from "vitest";
import {
  BALANCE_WINDOW_DAYS,
  FUTURE_SLACK_MS,
  balanceWindow,
  isFutureTime,
  planGoalReplacement,
  sortGoals,
} from "./model";

describe("isFutureTime", () => {
  const now = new Date("2026-11-01T10:00:00Z");

  it("allows up to the clock-skew slack past now", () => {
    expect(isFutureTime(now, now)).toBe(false);
    expect(isFutureTime(new Date(now.getTime() + FUTURE_SLACK_MS), now)).toBe(false);
    expect(isFutureTime(new Date(now.getTime() + FUTURE_SLACK_MS + 1), now)).toBe(true);
  });

  it("never rejects the past", () => {
    expect(isFutureTime(new Date("2020-01-01T00:00:00Z"), now)).toBe(false);
  });
});

describe("planGoalReplacement", () => {
  const latest = { weight_kg: 80, body_fat_pct: 22, body_fat_kg: 17.6, skeletal_muscle_kg: null };

  it("only retargets goals the user already has, so their start_value stays", () => {
    const plan = planGoalReplacement([{ metric: "weight_kg", target: 75 }], new Set(["weight_kg"]), latest);
    expect(plan).toEqual({ retarget: [{ metric: "weight_kg", target: 75 }], create: [] });
  });

  it("starts new goals from the latest scan's value", () => {
    const plan = planGoalReplacement(
      [
        { metric: "weight_kg", target: 75 },
        { metric: "body_fat_pct", target: 18 },
      ],
      new Set(["weight_kg"]),
      latest
    );
    expect(plan.create).toEqual([{ metric: "body_fat_pct", target: 18, start_value: 22 }]);
  });

  it("rejects a new goal with no value to start from", () => {
    expect(() =>
      planGoalReplacement([{ metric: "skeletal_muscle_kg", target: 36 }], new Set(), latest)
    ).toThrow("No scan with skeletal_muscle_kg to start a goal from");
    expect(() => planGoalReplacement([{ metric: "weight_kg", target: 75 }], new Set(), null)).toThrow(
      "No scan with weight_kg"
    );
  });

  it("needs no baseline when the metric already has a goal", () => {
    const plan = planGoalReplacement([{ metric: "weight_kg", target: 70 }], new Set(["weight_kg"]), null);
    expect(plan.retarget).toHaveLength(1);
  });

  it("an empty set writes nothing", () => {
    expect(planGoalReplacement([], new Set(["weight_kg"]), latest)).toEqual({ retarget: [], create: [] });
  });
});

describe("sortGoals", () => {
  it("orders goals weight, fat, muscle", () => {
    const sorted = sortGoals([
      { metric: "skeletal_muscle_kg", target: 36, start_value: 35 },
      { metric: "body_fat_kg", target: 15, start_value: 17.6 },
      { metric: "weight_kg", target: 75, start_value: 80 },
    ]);
    expect(sorted.map((g) => g.metric)).toEqual(["weight_kg", "body_fat_kg", "skeletal_muscle_kg"]);
  });
});

describe("balanceWindow", () => {
  it(`spans ${BALANCE_WINDOW_DAYS} days ending today, today included`, () => {
    expect(balanceWindow("2026-11-28")).toEqual({ from: "2026-11-01", to: "2026-11-28" });
  });

  it("crosses month and year boundaries", () => {
    expect(balanceWindow("2026-01-10")).toEqual({ from: "2025-12-14", to: "2026-01-10" });
  });
});
