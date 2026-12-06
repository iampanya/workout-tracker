// Profiles use cases: fn(deps, userId, ...).

import { MAX_REGENERATE_ATTEMPTS, generateReferralCode, type Profile, type ReferralInfo } from "./model";
import type { ProfileDeps } from "./ports";

export const PROFILE_ERRORS = {
  notFound: "Profile not found",
  noUniqueCode: "Could not generate a unique referral code, please try again",
} as const;

export async function getProfile(deps: Pick<ProfileDeps, "profiles">, userId: string): Promise<Profile> {
  const row = await deps.profiles.find(userId);
  if (!row) throw new Error(PROFILE_ERRORS.notFound);
  return { username: row.username, createdAt: row.createdAt };
}

// The caller's own referral code plus how many accounts they invited.
export async function getReferralInfo(deps: Pick<ProfileDeps, "profiles">, userId: string): Promise<ReferralInfo> {
  const row = await deps.profiles.find(userId);
  if (!row) throw new Error(PROFILE_ERRORS.notFound);
  const invitedCount = await deps.profiles.invitedCount(userId);
  return { code: row.referralCode, invitedCount };
}

// Everything /profile shows. Independent reads, run in parallel.
export async function getProfilePage(
  deps: Pick<ProfileDeps, "profiles">,
  userId: string
): Promise<{ profile: Profile; referral: ReferralInfo }> {
  const [profile, referral] = await Promise.all([getProfile(deps, userId), getReferralInfo(deps, userId)]);
  return { profile, referral };
}

// Assigns the caller a fresh referral code, invalidating the old one. Retries on the rare
// collision with another profile's code.
export async function regenerateReferralCode(deps: ProfileDeps, userId: string): Promise<string> {
  for (let attempt = 0; attempt < MAX_REGENERATE_ATTEMPTS; attempt++) {
    const code = generateReferralCode(deps.random);
    const result = await deps.profiles.setReferralCode(userId, code);
    if (result === "ok") return code;
    if (result === "notFound") throw new Error(PROFILE_ERRORS.notFound);
  }
  throw new Error(PROFILE_ERRORS.noUniqueCode);
}
