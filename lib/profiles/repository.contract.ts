// Shared contract for the ProfileRepository implementations: the same cases run against the
// in-memory fake (fake.contract.test.ts, npm test) and the Prisma adapter (prisma-adapter.test.ts,
// test:db), and every method is checked for per-user isolation (there is no RLS).

import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { generateReferralCode } from "./model";
import type { ProfileRepository } from "./ports";

export type ProfileContractHarness = {
  profiles: ProfileRepository;
  // A user with a provisioned profile (the signup trigger's job).
  newUser(): Promise<string>;
  // Marks `inviteeId` as referred by `inviterId` (legacy invite-link signups).
  refer(inviteeId: string, inviterId: string): Promise<void>;
};

export function describeProfileRepositoryContract(label: string, makeHarness: () => Promise<ProfileContractHarness>) {
  describe(`profile repository contract (${label})`, () => {
    async function setup() {
      const h = await makeHarness();
      return { h, owner: await h.newUser(), intruder: await h.newUser() };
    }

    it("finds only the caller's own profile", async () => {
      const { h, owner, intruder } = await setup();
      const mine = await h.profiles.find(owner);
      expect(mine).toMatchObject({ username: expect.any(String), referralCode: expect.stringMatching(/^.{8}$/) });
      expect(new Date(mine!.createdAt).toISOString()).toBe(mine!.createdAt);
      expect((await h.profiles.find(intruder))?.referralCode).not.toBe(mine!.referralCode);
      expect(await h.profiles.find(randomUUID())).toBeNull();
    });

    it("counts only the caller's invitees", async () => {
      const { h, owner, intruder } = await setup();
      await h.refer(await h.newUser(), owner);
      await h.refer(await h.newUser(), owner);
      expect(await h.profiles.invitedCount(owner)).toBe(2);
      expect(await h.profiles.invitedCount(intruder)).toBe(0);
    });

    it("sets the caller's code, and a missing profile is notFound", async () => {
      const { h, owner, intruder } = await setup();
      const before = await h.profiles.find(intruder);
      const code = generateReferralCode();
      expect(await h.profiles.setReferralCode(owner, code)).toBe("ok");
      expect((await h.profiles.find(owner))?.referralCode).toBe(code);
      expect(await h.profiles.find(intruder)).toEqual(before);
      expect(await h.profiles.setReferralCode(randomUUID(), generateReferralCode())).toBe("notFound");
    });

    it("another profile's code is a collision that writes nothing", async () => {
      const { h, owner, intruder } = await setup();
      const ownerCode = (await h.profiles.find(owner))!.referralCode;
      const intruderCode = (await h.profiles.find(intruder))!.referralCode;
      expect(await h.profiles.setReferralCode(intruder, ownerCode)).toBe("collision");
      expect((await h.profiles.find(intruder))?.referralCode).toBe(intruderCode);
      expect((await h.profiles.find(owner))?.referralCode).toBe(ownerCode);
    });
  });
}
