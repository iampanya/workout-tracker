// Shared contract for SessionRepository + SetRepository implementations. The same cases run
// against the in-memory fake (fake.contract.test.ts, npm test) and the Prisma adapter
// (prisma-adapter.test.ts, test:db), so the fake can't drift from real behavior — and every
// method is checked for per-user isolation, which is the adapter's job (there is no RLS).

import { describe, it, expect } from "vitest";
import type { SessionDeps } from "./ports";

export type ContractHarness = {
  deps: Pick<SessionDeps, "sessions" | "sets">;
  newUser(): Promise<string>;
  // An exercise the given user can see (their own custom one).
  newExercise(userId: string): Promise<string>;
  // Test-only reads of stored state the ports don't expose.
  peekSession(sessionId: string): Promise<{ completed_at: Date | null; notes: string | null } | null>;
  peekSet(setId: string): Promise<{ weight_kg: number; reps: number; is_warmup: boolean } | null>;
};

export function describeSessionRepositoryContract(
  label: string,
  makeHarness: () => Promise<ContractHarness>
) {
  describe(`session repositories contract (${label})`, () => {
    async function setup() {
      const h = await makeHarness();
      const owner = await h.newUser();
      const intruder = await h.newUser();
      const exerciseA = await h.newExercise(owner);
      const exerciseB = await h.newExercise(owner);
      return { h, owner, intruder, exerciseA, exerciseB, s: h.deps.sessions, sets: h.deps.sets };
    }

    async function sessionWithSet() {
      const ctx = await setup();
      const session = await ctx.s.create(ctx.owner, { routineId: null, name: null, sessionDate: "2026-01-05" }, []);
      const se = await ctx.s.insertExercise(ctx.owner, session.id, ctx.exerciseA, 0);
      const set = await ctx.sets.insert(ctx.owner, {
        sessionExerciseId: se.id,
        exerciseId: ctx.exerciseA,
        setNumber: 1,
        weightKg: 62.5,
        reps: 8,
        isWarmup: false,
      });
      return { ...ctx, session, se, set };
    }

    it("creates a session with the given fields and snapshots exercises in order", async () => {
      const { s, owner, exerciseA, exerciseB } = await setup();
      const session = await s.create(
        owner,
        { routineId: null, name: "Push", sessionDate: "2026-01-05" },
        [
          { exerciseId: exerciseA, position: 0 },
          { exerciseId: exerciseB, position: 1 },
        ]
      );
      expect(session).toMatchObject({ user_id: owner, routine_id: null, name: "Push", completed_at: null, notes: null });
      expect(session.session_date.toISOString().slice(0, 10)).toBe("2026-01-05");
      expect(await s.exerciseSetCounts(owner, session.id)).toEqual([0, 0]);
      expect(await s.maxExercisePosition(owner, session.id)).toBe(1);
    });

    it("creates a session with no exercises", async () => {
      const { s, owner } = await setup();
      const session = await s.create(owner, { routineId: null, name: null, sessionDate: "2026-01-05" }, []);
      expect(await s.exerciseSetCounts(owner, session.id)).toEqual([]);
      expect(await s.maxExercisePosition(owner, session.id)).toBeNull();
    });

    it("reports ownership only to the session's owner", async () => {
      const { s, owner, intruder } = await setup();
      const session = await s.create(owner, { routineId: null, name: null, sessionDate: "2026-01-05" }, []);
      expect(await s.isOwned(owner, session.id)).toBe(true);
      expect(await s.isOwned(intruder, session.id)).toBe(false);
    });

    it("keeps the highest position after a middle exercise is removed", async () => {
      const { s, owner, exerciseA, exerciseB } = await setup();
      const session = await s.create(owner, { routineId: null, name: null, sessionDate: "2026-01-05" }, []);
      await s.insertExercise(owner, session.id, exerciseA, 0);
      const middle = await s.insertExercise(owner, session.id, exerciseB, 1);
      await s.insertExercise(owner, session.id, exerciseA, 2);
      expect(await s.deleteExercise(owner, middle.id)).toBe(true);
      expect(await s.maxExercisePosition(owner, session.id)).toBe(2);
    });

    it("counts sets per exercise, and shows another user none of them", async () => {
      const { s, owner, intruder, session, exerciseB } = await sessionWithSet();
      await s.insertExercise(owner, session.id, exerciseB, 1);
      // Order is unspecified (the finish guard only needs the counts).
      expect((await s.exerciseSetCounts(owner, session.id)).sort()).toEqual([0, 1]);
      expect(await s.exerciseSetCounts(intruder, session.id)).toEqual([]);
      expect(await s.maxExercisePosition(intruder, session.id)).toBeNull();
    });

    it("removes a session exercise with its sets, but never another user's", async () => {
      const { s, sets, owner, intruder, se, set } = await sessionWithSet();
      expect(await s.deleteExercise(intruder, se.id)).toBe(false);
      expect(await sets.exerciseOfSet(owner, set.id)).not.toBeNull();

      expect(await s.deleteExercise(owner, se.id)).toBe(true);
      expect(await sets.exerciseOfSet(owner, set.id)).toBeNull();
    });

    it("completes a session only for its owner", async () => {
      const { h, s, owner, intruder, session } = await sessionWithSet();
      const at = new Date("2026-01-05T12:00:00Z");
      await s.complete(intruder, session.id, at);
      expect((await h.peekSession(session.id))?.completed_at).toBeNull();
      await s.complete(owner, session.id, at);
      expect((await h.peekSession(session.id))?.completed_at?.toISOString()).toBe(at.toISOString());
    });

    it("updates notes only for the owner", async () => {
      const { h, s, owner, intruder, session } = await sessionWithSet();
      expect(await s.updateNotes(intruder, session.id, "hijacked")).toBe(false);
      expect((await h.peekSession(session.id))?.notes).toBeNull();
      expect(await s.updateNotes(owner, session.id, "felt strong")).toBe(true);
      expect((await h.peekSession(session.id))?.notes).toBe("felt strong");
      expect(await s.updateNotes(owner, session.id, null)).toBe(true);
      expect((await h.peekSession(session.id))?.notes).toBeNull();
    });

    it("deletes a session with its sets, but never another user's", async () => {
      const { h, s, owner, intruder, session, set } = await sessionWithSet();
      await s.delete(intruder, session.id);
      expect(await s.isOwned(owner, session.id)).toBe(true);

      await s.delete(owner, session.id);
      expect(await h.peekSession(session.id)).toBeNull();
      expect(await h.peekSet(set.id)).toBeNull();
    });

    it("stores a set with a numeric weight and resolves its exercise for the owner only", async () => {
      const { sets, owner, intruder, se, set, exerciseA } = await sessionWithSet();
      expect(set).toMatchObject({ session_exercise_id: se.id, user_id: owner, exercise_id: exerciseA, set_number: 1, reps: 8, is_warmup: false });
      expect(set.weight_kg).toBe(62.5);
      expect(await sets.exerciseOfSessionExercise(owner, se.id)).toBe(exerciseA);
      expect(await sets.exerciseOfSessionExercise(intruder, se.id)).toBeNull();
      expect(await sets.exerciseOfSet(owner, set.id)).toBe(exerciseA);
      expect(await sets.exerciseOfSet(intruder, set.id)).toBeNull();
    });

    it("keeps the highest set number after a middle set is deleted", async () => {
      const { sets, owner, intruder, se, exerciseA } = await sessionWithSet();
      const second = await sets.insert(owner, { sessionExerciseId: se.id, exerciseId: exerciseA, setNumber: 2, weightKg: 60, reps: 8, isWarmup: false });
      await sets.insert(owner, { sessionExerciseId: se.id, exerciseId: exerciseA, setNumber: 3, weightKg: 60, reps: 8, isWarmup: false });
      await sets.delete(owner, second.id);
      expect(await sets.maxSetNumber(owner, se.id)).toBe(3);
      expect(await sets.maxSetNumber(intruder, se.id)).toBeNull();
    });

    it("updates a set for its owner and refuses another user", async () => {
      const { h, sets, owner, intruder, set } = await sessionWithSet();
      await expect(sets.update(intruder, set.id, { weightKg: 200, reps: 1, isWarmup: false })).rejects.toThrow();
      expect(await h.peekSet(set.id)).toEqual({ weight_kg: 62.5, reps: 8, is_warmup: false });

      const updated = await sets.update(owner, set.id, { weightKg: 65, reps: 6, isWarmup: true });
      expect(updated).toMatchObject({ id: set.id, weight_kg: 65, reps: 6, is_warmup: true });
    });

    it("deletes a set only for its owner", async () => {
      const { h, sets, owner, intruder, set } = await sessionWithSet();
      await sets.delete(intruder, set.id);
      expect(await h.peekSet(set.id)).not.toBeNull();
      await sets.delete(owner, set.id);
      expect(await h.peekSet(set.id)).toBeNull();
    });
  });
}
