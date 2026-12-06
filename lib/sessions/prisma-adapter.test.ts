import "dotenv/config";
import { describe, it, expect } from "vitest";
import { prisma } from "@/lib/db";
import { createTestUser } from "@/lib/test-helpers";
import { createCustomExerciseForUser } from "@/lib/exercises/testing/db-fixtures";
import { describeSessionRepositoryContract } from "./repository.contract";
import { makeSessionDeps } from "./prisma-adapter";

async function newExercise(userId: string) {
  const name = `Adapter ${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return (await createCustomExerciseForUser(prisma, userId, { name, muscleGroup: "Chest" })).id;
}

describeSessionRepositoryContract("Prisma", async () => ({
  deps: makeSessionDeps(prisma),
  newUser: async () => (await createTestUser()).userId,
  newExercise,
  peekSession: (id) =>
    prisma.sessions.findUnique({ where: { id }, select: { completed_at: true, notes: true } }),
  peekSet: async (id) => {
    const set = await prisma.sets.findUnique({
      where: { id },
      select: { weight_kg: true, reps: true, is_warmup: true },
    });
    return set ? { ...set, weight_kg: Number(set.weight_kg) } : null;
  },
}));

// What the in-memory fake can't show: Postgres constraints and numeric precision.
describe("sessions Prisma adapter", () => {
  const deps = makeSessionDeps(prisma);

  async function sessionExercise() {
    const { userId } = await createTestUser();
    const exerciseId = await newExercise(userId);
    const session = await deps.sessions.create(
      userId,
      { routineId: null, name: null, sessionDate: "2026-01-05" },
      [{ exerciseId, position: 0 }]
    );
    const [se] = await deps.logging.sessionExercisesWithSets(userId, session.id);
    return { userId, exerciseId, sessionExerciseId: se.id };
  }

  it("rejects a duplicate set number within a session exercise (unique constraint)", async () => {
    const { userId, exerciseId, sessionExerciseId } = await sessionExercise();
    const entry = { sessionExerciseId, exerciseId, setNumber: 1, weightKg: 60, reps: 8, isWarmup: false };
    await deps.sets.insert(userId, entry);
    await expect(deps.sets.insert(userId, entry)).rejects.toThrow();
  });

  it("maps numeric(6,2) weights to plain numbers without losing the cents", async () => {
    const { userId, exerciseId, sessionExerciseId } = await sessionExercise();
    const set = await deps.sets.insert(userId, {
      sessionExerciseId,
      exerciseId,
      setNumber: 1,
      weightKg: 102.75,
      reps: 3,
      isWarmup: false,
    });
    expect(set.weight_kg).toBe(102.75);
    expect(await deps.history.priorPr(userId, exerciseId)).toEqual({ weightKg: 102.75, reps: 3 });
  });
});
