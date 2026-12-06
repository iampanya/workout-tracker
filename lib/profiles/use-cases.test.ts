import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { CODE_ALPHABET, MAX_REGENERATE_ATTEMPTS } from "./model";
import { makeFakeProfileDeps } from "./testing/fake";
import { PROFILE_ERRORS, getProfile, getProfilePage, regenerateReferralCode } from "./use-cases";

function setup() {
  const deps = makeFakeProfileDeps();
  const owner = randomUUID();
  deps.addProfile(owner);
  return { deps, owner };
}

// A random source that always yields the same code ("AAAAAAAA" for 0).
const constant = (value: number) => () => value;

describe("getProfile / getProfilePage", () => {
  it("returns the profile and referral info together", async () => {
    const { deps, owner } = setup();
    deps.addProfile(randomUUID(), owner);
    const page = await getProfilePage(deps, owner);
    expect(page.profile).toEqual({ username: "user_1", createdAt: "2026-09-15T00:00:00.000Z" });
    expect(page.referral).toEqual({ code: deps.state.profiles.get(owner)!.referralCode, invitedCount: 1 });
  });

  it("throws for a user without a profile", async () => {
    const { deps } = setup();
    await expect(getProfile(deps, randomUUID())).rejects.toThrow(PROFILE_ERRORS.notFound);
    await expect(getProfilePage(deps, randomUUID())).rejects.toThrow(PROFILE_ERRORS.notFound);
  });
});

describe("regenerateReferralCode", () => {
  it("assigns a fresh code", async () => {
    const { deps, owner } = setup();
    deps.random = constant(0);
    expect(await regenerateReferralCode(deps, owner)).toBe("AAAAAAAA");
    expect(deps.state.profiles.get(owner)!.referralCode).toBe("AAAAAAAA");
  });

  it("retries past a collision with another profile's code", async () => {
    const { deps, owner } = setup();
    const other = randomUUID();
    deps.addProfile(other);
    deps.state.profiles.get(other)!.referralCode = "AAAAAAAA";
    // First code collides (all 0 → "AAAAAAAA"), the next is all "B".
    const values = [...Array(8).fill(0), ...Array(8).fill(1 / CODE_ALPHABET.length)];
    deps.random = () => values.shift()!;
    expect(await regenerateReferralCode(deps, owner)).toBe("BBBBBBBB");
  });

  it(`gives up after ${MAX_REGENERATE_ATTEMPTS} collisions, leaving the code unchanged`, async () => {
    const { deps, owner } = setup();
    const before = deps.state.profiles.get(owner)!.referralCode;
    const other = randomUUID();
    deps.addProfile(other);
    deps.state.profiles.get(other)!.referralCode = "AAAAAAAA";
    deps.random = constant(0);
    await expect(regenerateReferralCode(deps, owner)).rejects.toThrow(PROFILE_ERRORS.noUniqueCode);
    expect(deps.state.profiles.get(owner)!.referralCode).toBe(before);
  });

  it("throws for a user without a profile", async () => {
    const { deps } = setup();
    await expect(regenerateReferralCode(deps, randomUUID())).rejects.toThrow(PROFILE_ERRORS.notFound);
  });
});
