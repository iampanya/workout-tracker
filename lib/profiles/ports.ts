// What the profiles use cases need. Every method takes the caller's userId and the
// implementation MUST scope to it (no RLS) — repository.contract.ts proves it.

export type ProfileRow = { username: string; createdAt: string; referralCode: string };

export type SetReferralCodeResult = "ok" | "collision" | "notFound";

export interface ProfileRepository {
  // The caller's own profile; null when it doesn't exist.
  find(userId: string): Promise<ProfileRow | null>;
  // Accounts whose profile says the caller referred them (legacy invite-link signups).
  invitedCount(userId: string): Promise<number>;
  // "collision" when another profile already has the code (codes are unique); writes nothing.
  setReferralCode(userId: string, code: string): Promise<SetReferralCodeResult>;
}

export type ProfileDeps = { profiles: ProfileRepository; random: () => number };
