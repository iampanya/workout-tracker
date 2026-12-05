// Pure, DB-free helpers for the session-detail (history) view. Kept separate from
// history.ts (which pulls in the Prisma client) so these can run under plain `npm test`.

import { isBetterSet, type PrRecord } from "@/lib/pr";

export type SetSummary = {
  weight_kg: number;
  reps: number;
  is_warmup: boolean;
  set_number: number;
};

export type ExerciseSummary = {
  exerciseName: string;
  sets: SetSummary[];
};

export type SessionSummary = {
  exerciseCount: number;
  // Working sets only — warmups are excluded here just as they are from volume and PRs.
  setCount: number;
  // Volume load = weight × reps summed over working sets only (warmups excluded, matching
  // how PRs are computed elsewhere).
  totalVolumeKg: number;
};

export function computeSessionSummary(exercises: ExerciseSummary[]): SessionSummary {
  let setCount = 0;
  let totalVolumeKg = 0;
  for (const exercise of exercises) {
    for (const set of exercise.sets) {
      if (!set.is_warmup) {
        setCount += 1;
        totalVolumeKg += set.weight_kg * set.reps;
      }
    }
  }
  return {
    exerciseCount: exercises.length,
    setCount,
    totalVolumeKg: Math.round(totalVolumeKg),
  };
}

// The heaviest working set of an exercise (warmups ignored), ties broken by higher reps.
// Returns null when the exercise has only warmups or no sets at all.
export function topWorkingSet(sets: SetSummary[]): SetSummary | null {
  let best: SetSummary | null = null;
  for (const set of sets) {
    if (set.is_warmup) continue;
    if (best === null || isBetterSet(toRecord(set), toRecord(best))) best = set;
  }
  return best;
}

function toRecord(set: SetSummary): PrRecord {
  return { weightKg: set.weight_kg, reps: set.reps };
}

// Display set numbers: each working set's position among the working sets, in the given (logged)
// order; warmups get null and are shown as "W". Never the stored set_number, which counts warmups
// and keeps gaps after a delete. e.g. [W, W, work, work, W, work] -> [null, null, 1, 2, null, 3].
export function workingSetNumbers(sets: { is_warmup: boolean }[]): (number | null)[] {
  let n = 0;
  return sets.map((set) => (set.is_warmup ? null : ++n));
}

// Per-exercise counts, rendered by the `common.setCount` message ("2 sets + 2W" / "2 เซ็ต + 2W").
export function countSets(sets: { is_warmup: boolean }[]): { working: number; warmups: number } {
  const warmups = sets.filter((s) => s.is_warmup).length;
  return { working: sets.length - warmups, warmups };
}

// Whole minutes between start and completion, or null if either timestamp is missing
// or the result isn't a positive duration.
export function sessionDurationMinutes(
  startedAt: string | null,
  completedAt: string | null
): number | null {
  if (!startedAt || !completedAt) return null;
  const start = Date.parse(startedAt);
  const end = Date.parse(completedAt);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  const minutes = Math.round((end - start) / 60000);
  return minutes > 0 ? minutes : null;
}

// 75 -> { hours: 1, minutes: 15, mm: "15" }, rendered by the `common.duration` message
// ("45 min" / "1h 15m"; "45 นาที" / "1 ชม. 15 นาที").
export function splitDuration(minutes: number): { hours: number; minutes: number; mm: string } {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return { hours, minutes: rest, mm: String(rest).padStart(2, "0") };
}
