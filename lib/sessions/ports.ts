// What the sessions use cases need from the outside world. Intent methods (not load/save of a
// whole aggregate) keep the query count of each action what it was. Every method takes the
// caller's userId and the implementation MUST scope to it — per-user isolation lives in the
// adapter (no RLS), and repository.contract.ts proves it for each implementation.

import type { PrRecord } from "@/lib/pr";
import type { WeightStep } from "@/lib/insights/progression";
import type { RoutineTarget } from "@/lib/routines/model";
import type { LastSession } from "./last-session";
import type {
  CompletedSessionListItem,
  InProgressSession,
  PreviousSessionComparison,
  SessionDetail,
  SessionExercise,
  SessionPr,
  SetEntry,
  SetValues,
  WorkoutSession,
} from "./model";

export type NewSession = { routineId: string | null; name: string | null; sessionDate: string };

export interface SessionRepository {
  // Inserts the session, then its exercises (a routine snapshot) when there are any.
  create(
    userId: string,
    session: NewSession,
    exercises: { exerciseId: string; position: number }[]
  ): Promise<WorkoutSession>;
  isOwned(userId: string, sessionId: string): Promise<boolean>;
  maxExercisePosition(userId: string, sessionId: string): Promise<number | null>;
  insertExercise(
    userId: string,
    sessionId: string,
    exerciseId: string,
    position: number
  ): Promise<SessionExercise>;
  // false when the session exercise isn't the caller's.
  deleteExercise(userId: string, sessionExerciseId: string): Promise<boolean>;
  // Set count of each of the session's exercises, in no particular order (empty when none, or
  // not the caller's).
  exerciseSetCounts(userId: string, sessionId: string): Promise<number[]>;
  complete(userId: string, sessionId: string, at: Date): Promise<void>;
  delete(userId: string, sessionId: string): Promise<void>;
  // false when the session isn't the caller's.
  updateNotes(userId: string, sessionId: string, notes: string | null): Promise<boolean>;
}

export interface SetRepository {
  // The exercise behind a session exercise / set the caller owns; null otherwise.
  exerciseOfSessionExercise(userId: string, sessionExerciseId: string): Promise<string | null>;
  exerciseOfSet(userId: string, setId: string): Promise<string | null>;
  maxSetNumber(userId: string, sessionExerciseId: string): Promise<number | null>;
  insert(
    userId: string,
    entry: { sessionExerciseId: string; exerciseId: string; setNumber: number } & SetValues
  ): Promise<SetEntry>;
  update(userId: string, setId: string, values: SetValues): Promise<SetEntry>;
  delete(userId: string, setId: string): Promise<void>;
}

export interface TrainingHistory {
  // Best working set ever logged for an exercise (in-progress sessions included).
  priorPr(userId: string, exerciseId: string): Promise<PrRecord | null>;
  priorPrs(userId: string, exerciseIds: string[]): Promise<Record<string, PrRecord>>;
  // Sets of the latest completed sessions per exercise, newest first, excluding one session.
  recentSessionSets(
    userId: string,
    exerciseIds: string[],
    excludeSessionId: string
  ): Promise<Record<string, LastSession[]>>;
  // PRs set in a session (beat every earlier session), heaviest first.
  sessionPrs(userId: string, sessionId: string): Promise<SessionPr[]>;
}

export type LoggingSessionHeader = {
  routineId: string | null;
  name: string | null;
  routineName: string | null;
  startedAt: Date;
  notes: string | null;
};

export type LoggingSessionExercise = {
  id: string;
  exercise_id: string;
  exercises: { name: string; muscle_group: string | null };
  sets: SetEntry[];
};

export interface LoggingReader {
  sessionHeader(userId: string, sessionId: string): Promise<LoggingSessionHeader | null>;
  // The session's exercises in position order, each with its sets.
  sessionExercisesWithSets(userId: string, sessionId: string): Promise<LoggingSessionExercise[]>;
}

// Query side of history, the dashboard and the layout: returns the view shapes they render
// directly (CQRS-lite). Pure SQL, so it is tested against the database only (read-model.db.test.ts).
export interface SessionReadModel {
  // The caller's unfinished sessions, newest first.
  inProgress(userId: string): Promise<InProgressSession[]>;
  // Completed sessions, newest session_date first (then newest completed_at), with list stats.
  completedList(userId: string, page: { take?: number; skip?: number }): Promise<CompletedSessionListItem[]>;
  // null when the session isn't the caller's.
  detail(userId: string, sessionId: string): Promise<SessionDetail>;
  // The latest earlier completed run of the session's routine, with its working-set volume; null
  // for a freeform session, the routine's first run, or a session that isn't the caller's.
  previousRoutineRun(userId: string, sessionId: string): Promise<PreviousSessionComparison | null>;
}

export type CatalogExercise = {
  id: string;
  name: string;
  muscle_group: string | null;
  is_preset: boolean;
};

// Owned by other domains: the sessions adapter implements them by delegating to the routines and
// exercises use cases.
export interface ExerciseCatalog {
  // Presets plus the caller's own exercises.
  isVisible(userId: string, exerciseId: string): Promise<boolean>;
  list(userId: string): Promise<CatalogExercise[]>;
  recentIds(userId: string): Promise<string[]>;
}

export type { RoutineTarget };

export interface RoutineTemplates {
  // The routine's exercises in order. Throws when the routine isn't the caller's.
  exercisesFor(userId: string, routineId: string): Promise<{ exerciseId: string; position: number }[]>;
  targets(userId: string, routineId: string): Promise<Record<string, RoutineTarget>>;
}

export interface WeightStepReader {
  forExercises(userId: string, exerciseIds: string[]): Promise<Record<string, WeightStep>>;
}

export interface Clock {
  now(): Date;
}

export type SessionDeps = {
  sessions: SessionRepository;
  sets: SetRepository;
  history: TrainingHistory;
  logging: LoggingReader;
  readModel: SessionReadModel;
  catalog: ExerciseCatalog;
  routines: RoutineTemplates;
  weightSteps: WeightStepReader;
  clock: Clock;
};
