// Routines use cases: fn(deps, userId, cmd). Commands arrive already parsed (the server action
// runs the zod schema), and every outside dependency comes in through `deps` (ports.ts), so these
// run against the in-memory fake in unit tests and against Prisma in the app.

import type { z } from "zod";
import { nextPosition } from "@/lib/ordering";
import type {
  addRoutineExerciseSchema,
  createRoutineSchema,
  updateRoutineRepRangeSchema,
  updateRoutineTargetSetsSchema,
} from "@/lib/validation";
import {
  ROUTINE_ERRORS,
  moveWithin,
  type Routine,
  type RoutineExercise,
  type RoutineExerciseWithExercise,
  type RoutineListItem,
  type RoutineTarget,
} from "./model";
import type { RoutineDeps } from "./ports";

export type CreateRoutineCmd = z.infer<typeof createRoutineSchema>;
export type AddRoutineExerciseCmd = Omit<z.infer<typeof addRoutineExerciseSchema>, "position">;
export type UpdateTargetSetsCmd = z.infer<typeof updateRoutineTargetSetsSchema>;
export type UpdateRepRangeCmd = z.infer<typeof updateRoutineRepRangeSchema>;

export async function listRoutines(
  deps: Pick<RoutineDeps, "routines">,
  userId: string
): Promise<RoutineListItem[]> {
  return deps.routines.list(userId);
}

export async function createRoutine(
  deps: Pick<RoutineDeps, "routines">,
  userId: string,
  cmd: CreateRoutineCmd
): Promise<Routine> {
  return deps.routines.create(userId, { name: cmd.name, notes: cmd.notes ?? null });
}

export async function deleteRoutine(
  deps: Pick<RoutineDeps, "routines">,
  userId: string,
  routineId: string
): Promise<void> {
  await deps.routines.delete(userId, routineId);
}

// The routine and its exercises in order. Throws when the routine isn't the caller's — starting a
// session from someone else's routine must fail before anything is inserted.
export async function getRoutineExercises(
  deps: Pick<RoutineDeps, "routines">,
  userId: string,
  routineId: string
): Promise<{ routine: Routine; exercises: RoutineExerciseWithExercise[] }> {
  const found = await deps.routines.findWithExercises(userId, routineId);
  if (!found) throw new Error(ROUTINE_ERRORS.routineNotFound);
  return found;
}

// Everything the routine editor (/routines/[routineId]) needs, in one round. null when the
// routine doesn't exist or isn't the caller's (the page turns that into a 404).
export async function getRoutineEditorView(deps: RoutineDeps, userId: string, routineId: string) {
  const [found, availableExercises, recentExerciseIds] = await Promise.all([
    deps.routines.findWithExercises(userId, routineId),
    deps.catalog.list(userId),
    deps.catalog.recentIds(userId),
  ]);
  if (!found) return null;
  return { ...found, availableExercises, recentExerciseIds };
}

export async function addExercise(
  deps: RoutineDeps,
  userId: string,
  cmd: AddRoutineExerciseCmd
): Promise<RoutineExercise> {
  // The new row carries the caller's user_id, but that alone doesn't prove the routine is theirs.
  if (!(await deps.routines.isOwned(userId, cmd.routineId))) {
    throw new Error(ROUTINE_ERRORS.routineNotFound);
  }
  // Without this a caller could reference a nonexistent (or someone else's) exercise, later
  // crashing consumers that read entry.exercise.name off a null join.
  if (!(await deps.catalog.isVisible(userId, cmd.exerciseId))) {
    throw new Error(ROUTINE_ERRORS.exerciseNotVisible);
  }
  const position = nextPosition(await deps.routines.maxPosition(userId, cmd.routineId));
  return deps.routines.insertExercise(userId, {
    routineId: cmd.routineId,
    exerciseId: cmd.exerciseId,
    position,
    targetSets: cmd.targetSets ?? null,
  });
}

export async function removeExercise(
  deps: Pick<RoutineDeps, "routines">,
  userId: string,
  routineExerciseId: string
): Promise<void> {
  await deps.routines.removeExercise(userId, routineExerciseId);
}

// Moves an exercise one step up or down; a no-op at either end of the routine.
export async function moveExercise(
  deps: Pick<RoutineDeps, "routines">,
  userId: string,
  routineExerciseId: string,
  direction: "up" | "down"
): Promise<void> {
  const siblings = await deps.routines.siblingsOf(userId, routineExerciseId);
  if (!siblings) throw new Error(ROUTINE_ERRORS.routineExerciseNotFound);
  const swap = moveWithin(siblings, routineExerciseId, direction);
  if (swap) await deps.routines.swapPositions(userId, swap.moving, swap.neighbor);
}

// Planned working sets for one exercise in a routine (null clears it).
export async function updateTargetSets(
  deps: Pick<RoutineDeps, "routines">,
  userId: string,
  routineExerciseId: string,
  cmd: UpdateTargetSetsCmd
): Promise<void> {
  if (!(await deps.routines.updateTargetSets(userId, routineExerciseId, cmd.targetSets))) {
    throw new Error(ROUTINE_ERRORS.routineExerciseNotFound);
  }
}

// Rep range for one exercise in a routine (null clears it).
export async function updateRepRange(
  deps: Pick<RoutineDeps, "routines">,
  userId: string,
  routineExerciseId: string,
  cmd: UpdateRepRangeCmd
): Promise<void> {
  if (!(await deps.routines.updateRepRange(userId, routineExerciseId, cmd.repRange))) {
    throw new Error(ROUTINE_ERRORS.routineExerciseNotFound);
  }
}

export async function getRoutineTargets(
  deps: Pick<RoutineDeps, "routines">,
  userId: string,
  routineId: string
): Promise<Record<string, RoutineTarget>> {
  return deps.routines.targets(userId, routineId);
}
