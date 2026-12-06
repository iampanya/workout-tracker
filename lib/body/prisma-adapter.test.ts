import "dotenv/config";
import { prisma } from "@/lib/db";
import { createTestUser } from "@/lib/test-helpers";
import { describeBodyRepositoryContract } from "./repository.contract";
import { makeBodyDeps } from "./prisma-adapter";

// TrainingVolume (working sets per muscle group) is SQL over sets/sessions; its behavior and
// isolation are covered by use-cases.db.test.ts.
describeBodyRepositoryContract("Prisma", async () => ({
  deps: makeBodyDeps(prisma),
  newUser: async () => (await createTestUser()).userId,
}));
