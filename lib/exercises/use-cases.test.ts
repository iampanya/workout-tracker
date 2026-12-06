import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { defaultWeightStep } from "@/lib/insights/progression";
import { EXERCISE_ERRORS } from "./model";
import { makeFakeExerciseDeps } from "./testing/fake";
import {
  RECENT_EXERCISES,
  archiveExercise,
  createCustomExercise,
  getExerciseProgressView,
  getWeightSteps,
  listExercises,
  listRecentExerciseIds,
  setWeightStep,
} from "./use-cases";

function setup() {
  const deps = makeFakeExerciseDeps();
  const owner = randomUUID();
  const intruder = randomUUID();
  const press = deps.addPreset("Overhead Press", "Shoulders");
  return { deps, owner, intruder, press };
}

describe("createCustomExercise / archiveExercise", () => {
  it("creates the user's exercise with its muscle group", async () => {
    const { deps, owner } = setup();
    const created = await createCustomExercise(deps, owner, { name: "Cable Fly", muscleGroup: "Chest" });
    expect(created).toMatchObject({ user_id: owner, name: "Cable Fly", muscle_group: "Chest", is_preset: false });
    expect((await listExercises(deps, owner)).map((e) => e.name)).toContain("Cable Fly");
  });

  it("archives the user's own exercise; anything else is an error", async () => {
    const { deps, owner, intruder, press } = setup();
    const mine = await createCustomExercise(deps, owner, { name: "Temp", muscleGroup: "Legs" });
    await expect(archiveExercise(deps, intruder, mine.id)).rejects.toThrow(EXERCISE_ERRORS.notOwned);
    await expect(archiveExercise(deps, owner, press.id)).rejects.toThrow(EXERCISE_ERRORS.notOwned);
    await archiveExercise(deps, owner, mine.id);
    expect((await listExercises(deps, owner)).map((e) => e.id)).not.toContain(mine.id);
  });
});

describe("weight steps", () => {
  it("returns {} for no ids and skips exercises the user can't see", async () => {
    const { deps, owner, intruder, press } = setup();
    const theirs = await createCustomExercise(deps, intruder, { name: "Secret", muscleGroup: "Back" });
    expect(await getWeightSteps(deps, owner, [])).toEqual({});
    const steps = await getWeightSteps(deps, owner, [press.id, press.id, theirs.id]);
    expect(Object.keys(steps)).toEqual([press.id]);
    expect(steps[press.id]).toEqual(defaultWeightStep("Shoulders"));
  });

  it("sets a custom step, returns it resolved, and clears it back to automatic", async () => {
    const { deps, owner, press } = setup();
    deps.state.loggedWeights.set(owner, { [press.id]: [40, 42.5, 45, 47.5] });

    const custom = await setWeightStep(deps, owner, press.id, { weightStepKg: 1 });
    expect(custom).toEqual({ kg: 1, source: "custom", autoKg: 2.5, autoSource: "history" });

    const cleared = await setWeightStep(deps, owner, press.id, { weightStepKg: null });
    expect(cleared).toEqual({ kg: 2.5, source: "history", autoKg: 2.5, autoSource: "history" });
    expect(deps.state.customSteps.size).toBe(0);
  });

  it("rejects a step for an exercise the user can't see, storing nothing", async () => {
    const { deps, owner, intruder } = setup();
    const theirs = await createCustomExercise(deps, intruder, { name: "Secret", muscleGroup: "Back" });
    await expect(setWeightStep(deps, owner, theirs.id, { weightStepKg: 5 })).rejects.toThrow(
      EXERCISE_ERRORS.notFound
    );
    await expect(setWeightStep(deps, owner, randomUUID(), { weightStepKg: 5 })).rejects.toThrow(
      EXERCISE_ERRORS.notFound
    );
    expect(deps.state.customSteps.size).toBe(0);
  });
});

describe("getExerciseProgressView", () => {
  it("returns the exercise with its history, PR and weight step", async () => {
    const { deps, owner, press } = setup();
    const set = {
      id: "s1",
      session_id: "x",
      set_number: 1,
      session_date: "2026-06-01",
      weight_kg: 40,
      reps: 8,
      is_warmup: false,
    };
    deps.state.history.set(owner, { [press.id]: [set] });
    deps.state.prs.set(owner, { [press.id]: { weightKg: 40, reps: 8 } });

    const view = await getExerciseProgressView(deps, owner, press.id);
    expect(view).toEqual({
      exercise: { name: "Overhead Press", muscle_group: "Shoulders" },
      history: [set],
      pr: { weightKg: 40, reps: 8 },
      weightStep: defaultWeightStep("Shoulders"),
    });
  });

  it("is null for an exercise the user can't see", async () => {
    const { deps, owner, intruder } = setup();
    const theirs = await createCustomExercise(deps, intruder, { name: "Secret", muscleGroup: "Back" });
    expect(await getExerciseProgressView(deps, owner, theirs.id)).toBeNull();
  });
});

describe("listRecentExerciseIds", () => {
  it("defaults to the picker's Recent size", async () => {
    const { deps, owner } = setup();
    deps.state.recentIds.set(owner, Array.from({ length: 10 }, (_, i) => `e${i}`));
    expect(await listRecentExerciseIds(deps, owner)).toHaveLength(RECENT_EXERCISES);
    expect(await listRecentExerciseIds(deps, owner, 2)).toEqual(["e0", "e1"]);
  });
});
