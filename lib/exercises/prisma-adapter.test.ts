import "dotenv/config";
import { prisma } from "@/lib/db";
import { createTestUser } from "@/lib/test-helpers";
import { describeExerciseRepositoryContract } from "./repository.contract";
import { makeExerciseDeps } from "./prisma-adapter";

// The read model (TrainingLog: stats, recent, history, PR) is SQL over sets and the exercise_prs
// view; its behavior and isolation are covered by use-cases.db.test.ts and progress.db.test.ts.
describeExerciseRepositoryContract("Prisma", async () => ({
  deps: makeExerciseDeps(prisma),
  newUser: async () => (await createTestUser()).userId,
  preset: () =>
    prisma.exercises.findFirstOrThrow({
      where: { is_preset: true },
      select: { id: true, name: true, muscle_group: true },
    }),
}));
