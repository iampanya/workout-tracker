// What the exercises use cases need from the outside world. Intent methods keep each action's
// query count what it was. Every method takes the caller's userId and the implementation MUST
// scope to it — per-user isolation lives in the adapter (no RLS), and repository.contract.ts
// proves it for each implementation.

import type { PrRecord } from "@/lib/pr";
import type {
  Exercise,
  ExerciseHistorySet,
  ExerciseListItem,
  ExerciseStats,
  WeightStepInputs,
} from "./model";

export type NewExercise = { name: string; muscleGroup: string | null };

export interface ExerciseRepository {
  // Presets plus the user's own, sorted by muscle group then name; archived ones only on request.
  listVisible(userId: string, options?: { includeArchived?: boolean }): Promise<ExerciseListItem[]>;
  // A preset or the user's own exercise (archived included), or null.
  findVisible(userId: string, exerciseId: string): Promise<{ name: string; muscle_group: string | null } | null>;
  // Rejects a name the user already has, ignoring case.
  create(userId: string, exercise: NewExercise): Promise<Exercise>;
  // false when the exercise isn't the user's own custom one.
  archive(userId: string, exerciseId: string): Promise<boolean>;
}

export interface WeightStepStore {
  // Everything resolveWeightSteps needs for the given ids (deduplicated, non-empty).
  inputs(userId: string, exerciseIds: string[]): Promise<WeightStepInputs>;
  setCustom(userId: string, exerciseId: string, weightStepKg: number): Promise<void>;
  clearCustom(userId: string, exerciseId: string): Promise<void>;
}

// Read model over the user's logged sets (sets, sessions and the exercise_prs view).
export interface TrainingLog {
  // The exercise's sets, chronological (capped to the most recent ones).
  history(userId: string, exerciseId: string): Promise<ExerciseHistorySet[]>;
  pr(userId: string, exerciseId: string): Promise<PrRecord | null>;
  // Keyed by exercise id; only exercises the user has logged appear.
  stats(userId: string): Promise<Record<string, ExerciseStats>>;
  // Most recently done in a completed session first, archived exercises skipped.
  recentIds(userId: string, limit: number): Promise<string[]>;
}

export type ExerciseDeps = {
  exercises: ExerciseRepository;
  weightSteps: WeightStepStore;
  log: TrainingLog;
};
