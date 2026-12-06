import type { PrismaClient } from "@prisma/client";
import type { Profile } from "./model";
import { makeProfileDeps } from "./prisma-adapter";
import * as useCases from "./use-cases";

export type { Profile };

// Strangler: delegates to the use case until callers move to deps.profiles.
export async function getProfile(db: PrismaClient, userId: string): Promise<Profile> {
  return useCases.getProfile(makeProfileDeps(db), userId);
}
