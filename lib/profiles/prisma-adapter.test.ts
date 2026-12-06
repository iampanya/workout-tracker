import "dotenv/config";
import { prisma } from "@/lib/db";
import { createTestUser } from "@/lib/test-helpers";
import { describeProfileRepositoryContract } from "./repository.contract";
import { makeProfileRepository } from "./prisma-adapter";

describeProfileRepositoryContract("Prisma", async () => ({
  profiles: makeProfileRepository(prisma),
  // The on_public_user_created trigger provisions the profile (with a fresh referral code).
  newUser: async () => (await createTestUser()).userId,
  refer: async (inviteeId, inviterId) => {
    await prisma.profiles.update({ where: { id: inviteeId }, data: { referred_by: inviterId } });
  },
}));
