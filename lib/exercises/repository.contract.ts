// Shared contract for the ExerciseRepository + WeightStepStore implementations. The same cases run
// against the in-memory fake (fake.contract.test.ts, npm test) and the Prisma adapter
// (prisma-adapter.test.ts, test:db), so the fake can't drift from real behavior — and every method
// is checked for per-user isolation, which is the adapter's job (there is no RLS).

import { describe, it, expect } from "vitest";
import type { ExerciseDeps } from "./ports";

export type ExerciseContractHarness = {
  deps: Pick<ExerciseDeps, "exercises" | "weightSteps">;
  newUser(): Promise<string>;
  // An existing preset exercise.
  preset(): Promise<{ id: string; name: string; muscle_group: string | null }>;
};

const unique = (label: string) => `${label} ${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function describeExerciseRepositoryContract(
  label: string,
  makeHarness: () => Promise<ExerciseContractHarness>
) {
  describe(`exercise repositories contract (${label})`, () => {
    async function setup() {
      const h = await makeHarness();
      const owner = await h.newUser();
      const intruder = await h.newUser();
      return { h, owner, intruder, ex: h.deps.exercises, steps: h.deps.weightSteps };
    }

    it("creates a custom exercise owned by the user", async () => {
      const { ex, owner } = await setup();
      const name = unique("Cable Fly");
      const created = await ex.create(owner, { name, muscleGroup: "Chest" });
      expect(created).toMatchObject({
        user_id: owner,
        name,
        muscle_group: "Chest",
        is_preset: false,
        is_archived: false,
      });
    });

    it("lists presets and the user's own exercises, never someone else's", async () => {
      const { h, ex, owner, intruder } = await setup();
      const preset = await h.preset();
      const mine = await ex.create(owner, { name: unique("Mine"), muscleGroup: "Back" });
      const theirs = await ex.create(intruder, { name: unique("Theirs"), muscleGroup: "Back" });

      const ids = (await ex.listVisible(owner)).map((e) => e.id);
      expect(ids).toEqual(expect.arrayContaining([preset.id, mine.id]));
      expect(ids).not.toContain(theirs.id);
    });

    it("hides archived exercises from the list unless asked, but still finds them", async () => {
      const { ex, owner } = await setup();
      const mine = await ex.create(owner, { name: unique("Retired"), muscleGroup: "Legs" });
      expect(await ex.archive(owner, mine.id)).toBe(true);

      expect((await ex.listVisible(owner)).map((e) => e.id)).not.toContain(mine.id);
      expect((await ex.listVisible(owner, { includeArchived: true })).map((e) => e.id)).toContain(mine.id);
      expect(await ex.findVisible(owner, mine.id)).toEqual({ name: mine.name, muscle_group: "Legs" });
    });

    it("finds presets and own exercises only", async () => {
      const { h, ex, owner, intruder } = await setup();
      const preset = await h.preset();
      const theirs = await ex.create(intruder, { name: unique("Hidden"), muscleGroup: "Core" });
      expect(await ex.findVisible(owner, preset.id)).toEqual({
        name: preset.name,
        muscle_group: preset.muscle_group,
      });
      expect(await ex.findVisible(owner, theirs.id)).toBeNull();
      expect(await ex.findVisible(owner, "00000000-0000-0000-0000-000000000000")).toBeNull();
    });

    it("rejects a name the user already has, ignoring case — but not across users", async () => {
      const { ex, owner, intruder } = await setup();
      const name = unique("Incline Press");
      await ex.create(owner, { name, muscleGroup: "Chest" });
      await expect(ex.create(owner, { name: name.toLowerCase(), muscleGroup: "Chest" })).rejects.toThrow();
      await expect(ex.create(intruder, { name, muscleGroup: "Chest" })).resolves.toMatchObject({ name });
    });

    it("archives only the user's own custom exercise", async () => {
      const { h, ex, owner, intruder } = await setup();
      const preset = await h.preset();
      const mine = await ex.create(owner, { name: unique("Owned"), muscleGroup: "Arms" });

      expect(await ex.archive(intruder, mine.id)).toBe(false);
      expect(await ex.archive(owner, preset.id)).toBe(false);
      expect((await ex.listVisible(owner)).map((e) => e.id)).toContain(mine.id);
      expect(await ex.archive(owner, "00000000-0000-0000-0000-000000000000")).toBe(false);
    });

    it("stores a custom weight step per user, and clears it", async () => {
      const { h, steps, owner, intruder } = await setup();
      const preset = await h.preset();

      await steps.setCustom(owner, preset.id, 1.25);
      expect((await steps.inputs(owner, [preset.id])).customKg).toEqual({ [preset.id]: 1.25 });
      expect((await steps.inputs(intruder, [preset.id])).customKg).toEqual({});

      await steps.setCustom(owner, preset.id, 2); // upsert
      expect((await steps.inputs(owner, [preset.id])).customKg).toEqual({ [preset.id]: 2 });

      await steps.clearCustom(intruder, preset.id);
      expect((await steps.inputs(owner, [preset.id])).customKg).toEqual({ [preset.id]: 2 });
      await steps.clearCustom(owner, preset.id);
      expect((await steps.inputs(owner, [preset.id])).customKg).toEqual({});
    });

    it("loads weight-step inputs only for exercises the user can see", async () => {
      const { h, ex, steps, owner, intruder } = await setup();
      const preset = await h.preset();
      const theirs = await ex.create(intruder, { name: unique("Private"), muscleGroup: "Legs" });
      const inputs = await steps.inputs(owner, [preset.id, theirs.id]);
      expect(inputs.exercises).toEqual([{ id: preset.id, muscle_group: preset.muscle_group }]);
      expect(inputs.loggedWeights).toEqual({});
    });
  });
}
