// Profiles domain: the caller's profile row (username, join date) and its vestigial referral code.
// Pure — no Prisma, no framework.

export type Profile = {
  username: string;
  createdAt: string;
};

export type ReferralInfo = { code: string; invitedCount: number };

// Human-readable 8-char code alphabet, mirroring the SQL `gen_referral_code()` in
// prisma/migrations/0001_init (excludes 0/O, 1/I/L). Keep the two in sync.
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 8;
// Codes are unique (DB index); regenerating retries this many times on a collision.
export const MAX_REGENERATE_ATTEMPTS = 5;

// One candidate referral code. `random` returns [0, 1) like Math.random (injectable for tests).
export function generateReferralCode(random: () => number = Math.random): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)];
  }
  return code;
}
