// Shared contract for RoutineRepository implementations. The same cases run against the in-memory
// fake (fake.contract.test.ts, npm test) and the Prisma adapter (prisma-adapter.test.ts, test:db),
// so the fake can't drift from real behavior — and every method is checked for per-user
// isolation, which is the adapter's job (there is no RLS).

import { describe, it, expect } from "vitest";
import type { RoutineDeps } from "./ports";

export type RoutineContractHarness = {
  deps: Pick<RoutineDeps, "routines">;
  newUser(): Promise<string>;
  // An exercise the given user can see (their own custom one), with its name.
  newExercise(userId: string): Promise<{ id: string; name: string }>;
  // Test-only read of a stored entry the ports don't expose by id.
  peekEntry(id: string): Promise<{
    position: number;
    target_sets: number | null;
    target_reps_min: number | null;
    target_reps_max: number | null;
  } | null>;
};

export function describeRoutineRepositoryContract(
  label: string,
  makeHarness: () => Promise<RoutineContractHarness>
) {
  describe(`routine repository contract (${label})`, () => {
    // A routine of `owner` holding exercises at positions 0, 1, 2 (plus an intruder user).
    async function routineWithThree() {
      const h = await makeHarness();
      const owner = await h.newUser();
      const intruder = await h.newUser();
      const r = h.deps.routines;
      const routine = await r.create(owner, { name: "Push", notes: null });
      const exercises = [await h.newExercise(owner), await h.newExercise(owner), await h.newExercise(owner)];
      const entries = [];
      for (const [position, ex] of exercises.entries()) {
        entries.push(
          await r.insertExercise(owner, { routineId: routine.id, exerciseId: ex.id, position, targetSets: null })
        );
      }
      return { h, r, owner, intruder, routine, exercises, entries };
    }

    it("creates a routine and lists it, newest first, with its exercise preview", async () => {
      const { r, owner, intruder, routine, exercises } = await routineWithThree();
      expect(routine).toMatchObject({ user_id: owner, name: "Push", notes: null });
      const later = await r.create(owner, { name: "Pull", notes: "back day" });

      const list = await r.list(owner);
      expect(list.map((item) => item.id)).toEqual([later.id, routine.id]);
      expect(list[1]).toMatchObject({ exerciseCount: 3, exerciseNames: exercises.map((e) => e.name) });
      expect(list[0]).toMatchObject({ notes: "back day", exerciseCount: 0, exerciseNames: [] });
      expect(await r.list(intruder)).toEqual([]);
    });

    it("reads a routine with its exercises in order, only for its owner", async () => {
      const { r, owner, intruder, routine, exercises, entries } = await routineWithThree();
      const found = await r.findWithExercises(owner, routine.id);
      expect(found?.routine.id).toBe(routine.id);
      expect(found?.exercises.map((e) => e.id)).toEqual(entries.map((e) => e.id));
      expect(found?.exercises.map((e) => e.exercise.name)).toEqual(exercises.map((e) => e.name));

      expect(await r.findWithExercises(intruder, routine.id)).toBeNull();
      expect(await r.isOwned(owner, routine.id)).toBe(true);
      expect(await r.isOwned(intruder, routine.id)).toBe(false);
    });

    it("tracks the highest position, past the gap a removed entry leaves", async () => {
      const { r, owner, intruder, routine, entries } = await routineWithThree();
      const empty = await r.create(owner, { name: "Empty", notes: null });
      expect(await r.maxPosition(owner, empty.id)).toBeNull();

      await r.removeExercise(owner, entries[2].id);
      await r.removeExercise(owner, entries[1].id);
      expect(await r.maxPosition(owner, routine.id)).toBe(0);
      expect(await r.maxPosition(intruder, routine.id)).toBeNull();
    });

    it("rejects a second entry at a taken position", async () => {
      const { h, r, owner, routine } = await routineWithThree();
      const ex = await h.newExercise(owner);
      await expect(
        r.insertExercise(owner, { routineId: routine.id, exerciseId: ex.id, position: 1, targetSets: null })
      ).rejects.toThrow();
    });

    it("removes an entry only for its owner", async () => {
      const { h, r, owner, intruder, routine, entries } = await routineWithThree();
      await r.removeExercise(intruder, entries[0].id);
      expect(await h.peekEntry(entries[0].id)).not.toBeNull();

      await r.removeExercise(owner, entries[0].id);
      expect(await h.peekEntry(entries[0].id)).toBeNull();
      expect((await r.findWithExercises(owner, routine.id))?.exercises).toHaveLength(2);
    });

    it("deletes a routine with its entries, only for its owner", async () => {
      const { h, r, owner, intruder, routine, entries } = await routineWithThree();
      await r.delete(intruder, routine.id);
      expect(await r.isOwned(owner, routine.id)).toBe(true);

      await r.delete(owner, routine.id);
      expect(await r.findWithExercises(owner, routine.id)).toBeNull();
      expect(await h.peekEntry(entries[0].id)).toBeNull();
    });

    it("lists an entry's siblings for its owner only", async () => {
      const { r, owner, intruder, entries } = await routineWithThree();
      const siblings = await r.siblingsOf(owner, entries[1].id);
      expect(siblings?.map((s) => [s.id, s.position]).sort()).toEqual(
        entries.map((e) => [e.id, e.position]).sort()
      );
      expect(await r.siblingsOf(intruder, entries[1].id)).toBeNull();
      expect(await r.siblingsOf(owner, "00000000-0000-0000-0000-000000000000")).toBeNull();
    });

    it("swaps two positions", async () => {
      const { h, r, owner, entries } = await routineWithThree();
      await r.swapPositions(owner, entries[0], entries[2]);
      expect((await h.peekEntry(entries[0].id))?.position).toBe(2);
      expect((await h.peekEntry(entries[2].id))?.position).toBe(0);
    });

    it("changes nothing when a swap involves an entry that isn't the caller's", async () => {
      const { h, r, intruder, entries } = await routineWithThree();
      // The intruder's own routine, so the first update of the swap could succeed on its own.
      const theirs = await r.create(intruder, { name: "Theirs", notes: null });
      const theirEx = await h.newExercise(intruder);
      const theirEntry = await r.insertExercise(intruder, {
        routineId: theirs.id,
        exerciseId: theirEx.id,
        position: 5,
        targetSets: null,
      });

      await expect(r.swapPositions(intruder, theirEntry, entries[0])).rejects.toThrow();
      expect((await h.peekEntry(theirEntry.id))?.position).toBe(5);
      expect((await h.peekEntry(entries[0].id))?.position).toBe(0);
      await expect(r.swapPositions(intruder, entries[0], entries[1])).rejects.toThrow();
      expect((await h.peekEntry(entries[0].id))?.position).toBe(0);
    });

    it("sets and clears target sets and rep ranges, only for the owner", async () => {
      const { h, r, owner, intruder, entries } = await routineWithThree();
      const id = entries[0].id;
      expect(await r.updateTargetSets(owner, id, 4)).toBe(true);
      expect(await r.updateRepRange(owner, id, { min: 5, max: 8 })).toBe(true);
      expect(await h.peekEntry(id)).toMatchObject({ target_sets: 4, target_reps_min: 5, target_reps_max: 8 });

      expect(await r.updateTargetSets(intruder, id, 9)).toBe(false);
      expect(await r.updateRepRange(intruder, id, { min: 1, max: 2 })).toBe(false);
      expect(await h.peekEntry(id)).toMatchObject({ target_sets: 4, target_reps_min: 5, target_reps_max: 8 });

      expect(await r.updateTargetSets(owner, id, null)).toBe(true);
      expect(await r.updateRepRange(owner, id, null)).toBe(true);
      expect(await h.peekEntry(id)).toMatchObject({ target_sets: null, target_reps_min: null, target_reps_max: null });
    });

    it("exposes targets keyed by exercise id, only to the owner", async () => {
      const { r, owner, intruder, routine, exercises, entries } = await routineWithThree();
      await r.updateTargetSets(owner, entries[0].id, 3);
      await r.updateRepRange(owner, entries[1].id, { min: 10, max: 15 });
      expect(await r.targets(owner, routine.id)).toEqual({
        [exercises[0].id]: { targetSets: 3, repRange: null },
        [exercises[1].id]: { targetSets: null, repRange: { min: 10, max: 15 } },
        [exercises[2].id]: { targetSets: null, repRange: null },
      });
      expect(await r.targets(intruder, routine.id)).toEqual({});
    });
  });
}
