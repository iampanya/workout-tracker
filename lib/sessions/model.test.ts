import { describe, it, expect } from "vitest";
import {
  SESSION_ERRORS,
  assertCanFinish,
  isPrSet,
  nextPosition,
  nextSetNumber,
  normalizeNotes,
  sessionDisplayName,
} from "./model";

describe("nextSetNumber", () => {
  it("starts at 1", () => {
    expect(nextSetNumber(null)).toBe(1);
  });

  it("follows the highest number, so a gap left by a deleted middle set never collides", () => {
    // Sets 1, 2, 3 logged, set 2 deleted: max is still 3.
    expect(nextSetNumber(3)).toBe(4);
  });
});

describe("nextPosition", () => {
  it("starts at 0 and follows the highest position", () => {
    expect(nextPosition(null)).toBe(0);
    expect(nextPosition(2)).toBe(3);
  });
});

describe("assertCanFinish", () => {
  it("rejects a session with no exercises", () => {
    expect(() => assertCanFinish([])).toThrow(SESSION_ERRORS.finishWithoutExercises);
  });

  it("rejects a session where an exercise has no sets", () => {
    expect(() => assertCanFinish([2, 0])).toThrow(SESSION_ERRORS.finishWithEmptyExercise);
  });

  it("allows a session where every exercise has a set", () => {
    expect(() => assertCanFinish([1, 3])).not.toThrow();
  });
});

describe("isPrSet", () => {
  const prior = { weightKg: 100, reps: 5 };

  it("counts the first working set of an exercise", () => {
    expect(isPrSet({ weightKg: 20, reps: 5, isWarmup: false }, null)).toBe(true);
  });

  it("never counts a warmup, even a heavier one", () => {
    expect(isPrSet({ weightKg: 120, reps: 5, isWarmup: true }, prior)).toBe(false);
    expect(isPrSet({ weightKg: 20, reps: 5, isWarmup: true }, null)).toBe(false);
  });

  it("counts a heavier set, or more reps at the record weight", () => {
    expect(isPrSet({ weightKg: 102.5, reps: 1, isWarmup: false }, prior)).toBe(true);
    expect(isPrSet({ weightKg: 100, reps: 6, isWarmup: false }, prior)).toBe(true);
  });

  it("does not count an exact tie or a lighter set", () => {
    expect(isPrSet({ weightKg: 100, reps: 5, isWarmup: false }, prior)).toBe(false);
    expect(isPrSet({ weightKg: 95, reps: 12, isWarmup: false }, prior)).toBe(false);
  });
});

describe("normalizeNotes", () => {
  it("trims notes and clears blank ones", () => {
    expect(normalizeNotes("  felt strong  ")).toBe("felt strong");
    expect(normalizeNotes("   ")).toBeNull();
    expect(normalizeNotes("")).toBeNull();
  });
});

describe("sessionDisplayName", () => {
  it("prefers the snapshotted name, then the routine's, then the freeform label", () => {
    expect(sessionDisplayName({ name: "Push", routineName: "Push Day" }, "Freeform")).toBe("Push");
    expect(sessionDisplayName({ name: null, routineName: "Push Day" }, "Freeform")).toBe("Push Day");
    expect(sessionDisplayName({ name: null, routineName: null }, "Freeform")).toBe("Freeform");
    expect(sessionDisplayName({ name: null }, "Freeform")).toBe("Freeform");
  });
});
