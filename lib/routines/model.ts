// Routines domain: entity types and the rules a routine obeys. Pure — no Prisma, no framework.
//
// The entity shapes mirror the wire format the routine screens already consume (snake_case,
// timestamps as Date): server actions return them as-is (CreateRoutineForm reads `routine.id`).

import type { RepRange } from "./rep-range";

export type Routine = {
  id: string;
  user_id: string;
  name: string;
  notes: string | null;
  created_at: Date;
  updated_at: Date;
};

export type RoutineExercise = {
  id: string;
  routine_id: string;
  user_id: string;
  exercise_id: string;
  position: number;
  target_sets: number | null;
  target_reps_min: number | null;
  target_reps_max: number | null;
};

export type RoutineExerciseWithExercise = RoutineExercise & {
  exercise: { id: string; name: string; muscle_group: string | null };
};

// A routine plus a preview of its contents for list rows ("5 exercises · Bench, Squat, Row").
export type RoutineListItem = Routine & { exerciseCount: number; exerciseNames: string[] };

// Planned working sets and rep range for one exercise of a routine; a session started from the
// routine shows them while logging ("2/4 sets", next-session target).
export type RoutineTarget = { targetSets: number | null; repRange: RepRange | null };

// Messages are part of the contract: tests match on them.
export const ROUTINE_ERRORS = {
  routineNotFound: "Routine not found or not owned by user",
  exerciseNotVisible: "Exercise not found or not visible to user",
  routineExerciseNotFound: "Routine exercise not found or not owned by user",
} as const;

export const PREVIEW_NAMES = 3;

// `exerciseNames` are all of the routine's exercise names in order; the row shows the first few.
export function toListItem(routine: Routine, exerciseNames: string[]): RoutineListItem {
  return {
    ...routine,
    exerciseCount: exerciseNames.length,
    exerciseNames: exerciseNames.slice(0, PREVIEW_NAMES),
  };
}

export type Positioned = { id: string; position: number };

// The two entries to swap when moving `id` one step up or down within its routine, or null at an
// edge (or when `id` isn't in the list). The neighbor is the previous/next entry in order — not
// `position ± 1` — because removing an exercise leaves a gap in the positions.
export function moveWithin(
  entries: Positioned[],
  id: string,
  direction: "up" | "down"
): { moving: Positioned; neighbor: Positioned } | null {
  const ordered = [...entries].sort((a, b) => a.position - b.position);
  const index = ordered.findIndex((e) => e.id === id);
  if (index === -1) return null;
  const neighbor = ordered[direction === "up" ? index - 1 : index + 1];
  return neighbor ? { moving: ordered[index], neighbor } : null;
}
