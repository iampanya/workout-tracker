// In-memory implementation of the profiles ports, for unit tests (npm test, no database). It must
// behave like the Prisma adapter — repository.contract.ts runs the same cases against both.

import { generateReferralCode } from "../model";
import type { ProfileDeps } from "../ports";

type FakeProfile = { username: string; createdAt: string; referralCode: string; referredBy: string | null };

export type FakeProfileDeps = ProfileDeps & {
  state: { profiles: Map<string, FakeProfile> };
  // What the signup trigger does: a profile with a fresh code.
  addProfile(userId: string, referredBy?: string | null): void;
};

export function makeFakeProfileDeps(): FakeProfileDeps {
  const profiles = new Map<string, FakeProfile>();
  return {
    state: { profiles },
    random: Math.random,
    addProfile(userId, referredBy = null) {
      profiles.set(userId, {
        username: `user_${profiles.size + 1}`,
        createdAt: new Date("2026-09-15T00:00:00Z").toISOString(),
        referralCode: generateReferralCode(),
        referredBy,
      });
    },
    profiles: {
      async find(userId) {
        const p = profiles.get(userId);
        return p ? { username: p.username, createdAt: p.createdAt, referralCode: p.referralCode } : null;
      },
      async invitedCount(userId) {
        return [...profiles.values()].filter((p) => p.referredBy === userId).length;
      },
      async setReferralCode(userId, code) {
        const p = profiles.get(userId);
        if (!p) return "notFound";
        const taken = [...profiles.entries()].some(([id, other]) => id !== userId && other.referralCode === code);
        if (taken) return "collision";
        p.referralCode = code;
        return "ok";
      },
    },
  };
}
