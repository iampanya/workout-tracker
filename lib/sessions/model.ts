// Sessions domain: entity types and the rules a workout session obeys. Pure — no Prisma, no
// framework — so use cases and their unit tests depend on this, never on a database row type.
//
// The entity shapes deliberately mirror the wire format the logging UI already consumes
// (snake_case, weight_kg as a plain number, timestamps as Date): server actions return them
// as-is, and LoggingClient spreads a returned set straight into its state.

import { isNewPr, type PrRecord } from "@/lib/pr";

export type WorkoutSession = {
  id: string;
  user_id: string;
  routine_id: string | null;
  name: string | null;
  session_date: Date;
  started_at: Date;
  completed_at: Date | null;
  notes: string | null;
};

export type SessionExercise = {
  id: string;
  session_id: string;
  user_id: string;
  exercise_id: string;
  position: number;
  notes: string | null;
};

export type SetEntry = {
  id: string;
  session_exercise_id: string;
  user_id: string;
  exercise_id: string;
  set_number: number;
  weight_kg: number;
  reps: number;
  is_warmup: boolean;
  created_at: Date;
};

export type SetValues = { weightKg: number; reps: number; isWarmup: boolean };

export type SessionPr = { exerciseId: string; exerciseName: string } & PrRecord;

// Messages are part of the contract: tests and the client-side guard match on them.
export const SESSION_ERRORS = {
  sessionNotFound: "Session not found or not owned by user",
  exerciseNotVisible: "Exercise not found or not visible to user",
  sessionExerciseNotFound: "Session exercise not found or not owned by user",
  exerciseNotOwned: "Exercise not found or not owned by user",
  setNotFound: "Set not found or not owned by user",
  finishWithoutExercises: "Add at least one exercise with a logged set before finishing",
  finishWithEmptyExercise: "Remove exercises with no sets before finishing",
} as const;

// max(set_number) + 1, never count(*) + 1: deleting a middle set leaves a gap, so a count could
// collide with unique(session_exercise_id, set_number). Set numbers start at 1.
export function nextSetNumber(maxSetNumber: number | null): number {
  return maxSetNumber === null ? 1 : maxSetNumber + 1;
}

// Same rule for an exercise's position in the session (shared with routines).
export { nextPosition } from "@/lib/ordering";

// A session can finish only with at least one exercise, and every exercise needs a logged set.
// Takes the set count of each exercise in the session.
export function assertCanFinish(setCounts: number[]): void {
  if (setCounts.length === 0) throw new Error(SESSION_ERRORS.finishWithoutExercises);
  if (setCounts.some((n) => n === 0)) throw new Error(SESSION_ERRORS.finishWithEmptyExercise);
}

// A warmup never counts; a working set is a PR when it beats the prior record (heavier, or more
// reps at the same weight — see lib/pr.ts).
export function isPrSet(values: SetValues, prior: PrRecord | null): boolean {
  return !values.isWarmup && isNewPr({ weightKg: values.weightKg, reps: values.reps }, prior);
}

export function normalizeNotes(notes: string): string | null {
  const trimmed = notes.trim();
  return trimmed.length > 0 ? trimmed : null;
}

// ---- Read side: the string-dated shapes history, the dashboard and the layout render. ----

// session_date as YYYY-MM-DD, timestamps as ISO — the wire format server components pass to
// client components. One shape so history (completed) and dashboard (in-progress) stay in sync.
export type CompletedSession = {
  id: string;
  user_id: string;
  routine_id: string | null;
  name: string | null;
  session_date: string;
  started_at: string;
  completed_at: string | null;
  notes: string | null;
};

export type InProgressSession = CompletedSession & { routineName: string | null };

export type SessionListStats = {
  exerciseCount: number;
  setCount: number;
  // Working sets only (warmups excluded), matching computeSessionSummary.
  volumeKg: number;
  durationMin: number | null;
};

export type CompletedSessionListItem = CompletedSession & {
  routineName: string | null;
  stats: SessionListStats;
};

export type SessionDetail = {
  session: CompletedSession & { routineName: string | null };
  exercises: {
    exerciseId: string;
    exerciseName: string;
    sets: { weight_kg: number; reps: number; is_warmup: boolean; set_number: number }[];
  }[];
} | null;

export type PreviousSessionComparison = {
  sessionId: string;
  sessionDate: string;
  volumeKg: number;
};

// The display label for a session: the name snapshotted at start, falling back to the linked
// routine's current name, then the caller's translated "Freeform Workout".
export function sessionDisplayName(
  session: { name: string | null; routineName?: string | null },
  freeformLabel: string
): string {
  return session.name ?? session.routineName ?? freeformLabel;
}
