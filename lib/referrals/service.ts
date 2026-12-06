import type { PrismaClient } from "@prisma/client";
import { generateReferralCode, type ReferralInfo } from "@/lib/profiles/model";
import { makeProfileDeps } from "@/lib/profiles/prisma-adapter";
import * as useCases from "@/lib/profiles/use-cases";

export { generateReferralCode };
export type { ReferralInfo };

// Strangler: delegates to the profiles use cases until callers move to deps.profiles.
export async function getReferralInfo(db: PrismaClient, userId: string): Promise<ReferralInfo> {
  return useCases.getReferralInfo(makeProfileDeps(db), userId);
}

export async function regenerateReferralCode(db: PrismaClient, userId: string): Promise<string> {
  return useCases.regenerateReferralCode(makeProfileDeps(db), userId);
}
