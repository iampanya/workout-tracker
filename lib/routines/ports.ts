// What the routines use cases need from the outside world. Intent methods keep each action's
// query count what it was. Every method takes the caller's userId and the implementation MUST
// scope to it — per-user isolation lives in the adapter (no RLS), and repository.contract.ts
// proves it for each implementation.

import type { RepRange } from "./rep-range";
import type {
  Positioned,
  Routine,
  RoutineExercise,
  RoutineExerciseWithExercise,
  RoutineListItem,
  RoutineTarget,
} from "./model";

export type NewRoutine = { name: string; notes: string | null };

export type NewRoutineExercise = {
  routineId: string;
  exerciseId: string;
  position: number;
  targetSets: number | null;
};

export interface RoutineRepository {
  // Newest first, each with its exercise count and first names.
  list(userId: string): Promise<RoutineListItem[]>;
  create(userId: string, routine: NewRoutine): Promise<Routine>;
  // A no-op when the routine isn't the caller's; cascades to its exercises.
  delete(userId: string, routineId: string): Promise<void>;
  // The routine and its exercises in position order, or null when it isn't the caller's.
  findWithExercises(
    userId: string,
    routineId: string
  ): Promise<{ routine: Routine; exercises: RoutineExerciseWithExercise[] } | null>;
  isOwned(userId: string, routineId: string): Promise<boolean>;
  maxPosition(userId: string, routineId: string): Promise<number | null>;
  insertExercise(userId: string, entry: NewRoutineExercise): Promise<RoutineExercise>;
  // A no-op when the entry isn't the caller's.
  removeExercise(userId: string, routineExerciseId: string): Promise<void>;
  // Every entry (id + position) of the routine holding `routineExerciseId`, or null when that
  // entry isn't the caller's.
  siblingsOf(userId: string, routineExerciseId: string): Promise<Positioned[] | null>;
  // Swaps the positions of two entries of one routine atomically.
  swapPositions(userId: string, a: Positioned, b: Positioned): Promise<void>;
  // false when the entry isn't the caller's.
  updateTargetSets(userId: string, routineExerciseId: string, targetSets: number | null): Promise<boolean>;
  updateRepRange(userId: string, routineExerciseId: string, repRange: RepRange | null): Promise<boolean>;
  // Planned sets and rep range keyed by exercise_id ({} for a routine that isn't the caller's).
  targets(userId: string, routineId: string): Promise<Record<string, RoutineTarget>>;
}

export type CatalogExercise = {
  id: string;
  name: string;
  muscle_group: string | null;
  is_preset: boolean;
};

// Owned by the exercises domain, which hasn't moved yet: the routines adapter implements it by
// delegating to lib/exercises/service.ts until phase 4.
export interface ExerciseCatalog {
  // Presets plus the caller's own exercises.
  isVisible(userId: string, exerciseId: string): Promise<boolean>;
  list(userId: string): Promise<CatalogExercise[]>;
  recentIds(userId: string): Promise<string[]>;
}

export type RoutineDeps = {
  routines: RoutineRepository;
  catalog: ExerciseCatalog;
};
