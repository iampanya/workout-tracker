import { describe, it, expect } from "vitest";
import { defaultWeightStep } from "@/lib/insights/progression";
import { isVisibleTo, resolveWeightSteps } from "./model";

describe("isVisibleTo", () => {
  it("shows presets and the user's own exercises, never someone else's", () => {
    expect(isVisibleTo({ user_id: null }, "u1")).toBe(true);
    expect(isVisibleTo({ user_id: "u1" }, "u1")).toBe(true);
    expect(isVisibleTo({ user_id: "u2" }, "u1")).toBe(false);
  });
});

describe("resolveWeightSteps", () => {
  const exercises = [
    { id: "custom", muscle_group: "Chest" },
    { id: "history", muscle_group: "Chest" },
    { id: "default", muscle_group: "Arms" },
  ];

  it("prefers the custom value, then history, then the muscle-group default", () => {
    const steps = resolveWeightSteps({
      exercises,
      customKg: { custom: 1.25 },
      // 5 kg gaps, seen three times: accepted as the step.
      loggedWeights: { custom: [60, 65, 70, 75], history: [60, 65, 70, 75] },
    });
    expect(steps.custom).toMatchObject({ kg: 1.25, source: "custom", autoKg: 5, autoSource: "history" });
    expect(steps.history).toMatchObject({ kg: 5, source: "history" });
    expect(steps.default).toEqual(defaultWeightStep("Arms"));
  });

  it("only returns the exercises it was given", () => {
    const steps = resolveWeightSteps({
      exercises: [exercises[2]],
      customKg: { custom: 1.25 },
      loggedWeights: {},
    });
    expect(Object.keys(steps)).toEqual(["default"]);
    expect(resolveWeightSteps({ exercises: [], customKg: {}, loggedWeights: {} })).toEqual({});
  });
});
