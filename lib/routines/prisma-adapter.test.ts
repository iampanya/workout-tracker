import "dotenv/config";
import { describe, it, expect } from "vitest";
import { prisma } from "@/lib/db";
import { createTestUser } from "@/lib/test-helpers";
import { createCustomExerciseForUser } from "@/lib/exercises/testing/db-fixtures";
import { describeRoutineRepositoryContract } from "./repository.contract";
import { makeRoutineDeps } from "./prisma-adapter";

async function newExercise(userId: string) {
  const name = `Routine adapter ${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const exercise = await createCustomExerciseForUser(prisma, userId, { name, muscleGroup: "Back" });
  return { id: exercise.id, name };
}

describeRoutineRepositoryContract("Prisma", async () => ({
  deps: makeRoutineDeps(prisma),
  newUser: async () => (await createTestUser()).userId,
  newExercise,
  peekEntry: (id) =>
    prisma.routine_exercises.findUnique({
      where: { id },
      select: { position: true, target_sets: true, target_reps_min: true, target_reps_max: true },
    }),
}));

// What the in-memory fake can't show: the catalog delegating to the exercises domain.
describe("routines Prisma adapter", () => {
  const deps = makeRoutineDeps(prisma);

  it("sees presets and the caller's own exercises, never another user's", async () => {
    const { userId } = await createTestUser();
    const other = await createTestUser();
    const preset = await prisma.exercises.findFirstOrThrow({ where: { is_preset: true } });
    const mine = await newExercise(userId);
    const theirs = await newExercise(other.userId);

    expect(await deps.catalog.isVisible(userId, preset.id)).toBe(true);
    expect(await deps.catalog.isVisible(userId, mine.id)).toBe(true);
    expect(await deps.catalog.isVisible(userId, theirs.id)).toBe(false);
    const listed = (await deps.catalog.list(userId)).map((e) => e.id);
    expect(listed).toContain(mine.id);
    expect(listed).not.toContain(theirs.id);
  });
});
