import { describe, it, expect } from "vitest";
import { CODE_ALPHABET, CODE_LENGTH, generateReferralCode } from "./model";

describe("generateReferralCode", () => {
  it("produces an 8-char code from the unambiguous alphabet", () => {
    // Excludes 0/O and 1/I/L so codes stay readable/typeable.
    for (let i = 0; i < 100; i++) {
      const code = generateReferralCode();
      expect(code).toHaveLength(8);
      expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    }
  });

  it("maps the random source onto the alphabet, first to last", () => {
    expect(generateReferralCode(() => 0)).toBe("A".repeat(CODE_LENGTH));
    expect(generateReferralCode(() => 0.999999)).toBe(CODE_ALPHABET.at(-1)!.repeat(CODE_LENGTH));
  });
});
