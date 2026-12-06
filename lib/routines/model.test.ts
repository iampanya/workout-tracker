import { describe, it, expect } from "vitest";
import { nextPosition } from "@/lib/ordering";
import { PREVIEW_NAMES, moveWithin, toListItem, type Routine } from "./model";

const entries = [
  { id: "a", position: 0 },
  { id: "c", position: 2 }, // "b" (position 1) was removed, leaving a gap
  { id: "d", position: 3 },
];

describe("moveWithin", () => {
  it("swaps with the previous entry in order, across a gap", () => {
    expect(moveWithin(entries, "c", "up")).toEqual({
      moving: { id: "c", position: 2 },
      neighbor: { id: "a", position: 0 },
    });
  });

  it("swaps with the next entry in order", () => {
    expect(moveWithin(entries, "a", "down")).toEqual({
      moving: { id: "a", position: 0 },
      neighbor: { id: "c", position: 2 },
    });
  });

  it("orders by position, not by the input order", () => {
    const shuffled = [entries[2], entries[0], entries[1]];
    expect(moveWithin(shuffled, "d", "up")?.neighbor.id).toBe("c");
  });

  it("does nothing at the edges or for an unknown id", () => {
    expect(moveWithin(entries, "a", "up")).toBeNull();
    expect(moveWithin(entries, "d", "down")).toBeNull();
    expect(moveWithin(entries, "zzz", "up")).toBeNull();
    expect(moveWithin([], "a", "down")).toBeNull();
  });
});

describe("nextPosition", () => {
  it("starts at 0 and follows the highest position, past any gap", () => {
    expect(nextPosition(null)).toBe(0);
    expect(nextPosition(3)).toBe(4);
  });
});

describe("toListItem", () => {
  const routine: Routine = {
    id: "r1",
    user_id: "u1",
    name: "Push",
    notes: null,
    created_at: new Date("2026-01-01T00:00:00Z"),
    updated_at: new Date("2026-01-01T00:00:00Z"),
  };

  it("counts every exercise but keeps only the first names for the preview", () => {
    const names = ["Bench", "Squat", "Row", "Curl", "Dip"];
    const item = toListItem(routine, names);
    expect(item.exerciseCount).toBe(5);
    expect(item.exerciseNames).toEqual(names.slice(0, PREVIEW_NAMES));
    expect(item).toMatchObject({ id: "r1", name: "Push" });
  });

  it("handles an empty routine", () => {
    expect(toListItem(routine, [])).toMatchObject({ exerciseCount: 0, exerciseNames: [] });
  });
});
