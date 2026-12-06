// Prisma implementation of the profiles ports. Scopes every query to the caller's userId.

import { Prisma, type PrismaClient } from "@prisma/client";
import type { ProfileDeps, ProfileRepository } from "./ports";

export function makeProfileRepository(db: PrismaClient): ProfileRepository {
  return {
    async find(userId) {
      const row = await db.profiles.findUnique({
        where: { id: userId },
        select: { username: true, created_at: true, referral_code: true },
      });
      return row
        ? { username: row.username, createdAt: row.created_at.toISOString(), referralCode: row.referral_code }
        : null;
    },

    // The SECURITY DEFINER referral_count() RPC used to do this (RLS hid invitees' rows); with RLS
    // gone it's a plain count.
    invitedCount: (userId) => db.profiles.count({ where: { referred_by: userId } }),

    async setReferralCode(userId, code) {
      try {
        const result = await db.profiles.updateMany({ where: { id: userId }, data: { referral_code: code } });
        return result.count === 0 ? "notFound" : "ok";
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return "collision";
        throw err;
      }
    },
  };
}

export function makeProfileDeps(db: PrismaClient): ProfileDeps {
  return { profiles: makeProfileRepository(db), random: Math.random };
}
