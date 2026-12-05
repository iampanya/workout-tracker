import { describe, it, expect } from "vitest";
import {
  computeSessionSummary,
  topWorkingSet,
  workingSetNumbers,
  countSets,
  sessionDurationMinutes,
  splitDuration,
  type ExerciseSummary,
} from "./summary";

const set = (
  weight_kg: number,
  reps: number,
  is_warmup = false,
  set_number = 1
) => ({ weight_kg, reps, is_warmup, set_number });

describe("computeSessionSummary", () => {
  it("counts exercises, and excludes warmups from both set count and volume", () => {
    const exercises: ExerciseSummary[] = [
      { exerciseName: "Bench", sets: [set(40, 10, true, 1), set(80, 8, false, 2), set(80, 6, false, 3)] },
      { exerciseName: "Row", sets: [set(60, 10, false, 1)] },
    ];
    expect(computeSessionSummary(exercises)).toEqual({
      exerciseCount: 2,
      setCount: 3,
      totalVolumeKg: 80 * 8 + 80 * 6 + 60 * 10, // 640 + 480 + 600 = 1720
    });
  });

  it("rounds fractional volume and handles empty input", () => {
    expect(computeSessionSummary([])).toEqual({
      exerciseCount: 0,
      setCount: 0,
      totalVolumeKg: 0,
    });
    const frac: ExerciseSummary[] = [{ exerciseName: "x", sets: [set(2.5, 3)] }];
    expect(computeSessionSummary(frac).totalVolumeKg).toBe(8); // 7.5 -> 8
  });
});

describe("topWorkingSet", () => {
  it("picks the heaviest working set, breaking ties by reps", () => {
    expect(topWorkingSet([set(80, 5, false, 1), set(90, 3, false, 2), set(90, 5, false, 3)])).toEqual(
      set(90, 5, false, 3)
    );
  });

  it("ignores warmups and returns null when there are no working sets", () => {
    expect(topWorkingSet([set(100, 5, true, 1)])).toBeNull();
    expect(topWorkingSet([])).toBeNull();
  });
});

describe("workingSetNumbers", () => {
  const w = { is_warmup: true };
  const x = { is_warmup: false };

  it("numbers working sets 1..n and skips warmups wherever they fall", () => {
    expect(workingSetNumbers([w, w, x, x, w, x, x])).toEqual([null, null, 1, 2, null, 3, 4]);
  });

  it("ignores stored set_number gaps (numbering is positional)", () => {
    const sets = [set(80, 5, false, 1), set(80, 5, false, 3), set(80, 5, false, 7)];
    expect(workingSetNumbers(sets)).toEqual([1, 2, 3]);
  });

  it("handles empty and warmup-only lists", () => {
    expect(workingSetNumbers([])).toEqual([]);
    expect(workingSetNumbers([w, w])).toEqual([null, null]);
  });
});

describe("countSets", () => {
  const w = { is_warmup: true };
  const x = { is_warmup: false };

  it("counts working sets and warmups separately", () => {
    expect(countSets([x, x, x])).toEqual({ working: 3, warmups: 0 });
    expect(countSets([w, w, x, x])).toEqual({ working: 2, warmups: 2 });
    expect(countSets([w, w, w])).toEqual({ working: 0, warmups: 3 });
    expect(countSets([])).toEqual({ working: 0, warmups: 0 });
  });
});

describe("sessionDurationMinutes", () => {
  it("returns whole minutes between start and completion", () => {
    expect(
      sessionDurationMinutes("2026-08-11T10:00:00Z", "2026-08-11T10:58:00Z")
    ).toBe(58);
  });

  it("returns null for missing timestamps or non-positive durations", () => {
    expect(sessionDurationMinutes(null, "2026-08-11T10:58:00Z")).toBeNull();
    expect(sessionDurationMinutes("2026-08-11T10:00:00Z", null)).toBeNull();
    expect(
      sessionDurationMinutes("2026-08-11T10:58:00Z", "2026-08-11T10:00:00Z")
    ).toBeNull();
  });
});

describe("splitDuration", () => {
  it("splits minutes into hours, minutes and zero-padded minutes", () => {
    expect(splitDuration(45)).toEqual({ hours: 0, minutes: 45, mm: "45" });
    expect(splitDuration(75)).toEqual({ hours: 1, minutes: 15, mm: "15" });
    expect(splitDuration(120)).toEqual({ hours: 2, minutes: 0, mm: "00" });
    expect(splitDuration(125)).toEqual({ hours: 2, minutes: 5, mm: "05" });
  });
});
