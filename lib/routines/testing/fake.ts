// In-memory implementation of the routines ports, for unit tests (npm test, no database). It
// must behave like the Prisma adapter — repository.contract.ts runs the same cases against both,
// including per-user isolation. Things only SQL can show (the min/max check constraint) are
// covered by the DB tests instead.

import { randomUUID } from "node:crypto";
import { toRepRange } from "../rep-range";
import { toListItem, type Routine, type RoutineExercise } from "../model";
import type { CatalogExercise, RoutineDeps } from "../ports";

type CatalogEntry = CatalogExercise & { user_id: string | null };

export type FakeRoutineState = {
  routines: Routine[];
  entries: RoutineExercise[];
  catalog: Map<string, CatalogEntry>;
  recentExerciseIds: Map<string, string[]>;
};

export type FakeRoutineDeps = RoutineDeps & {
  state: FakeRoutineState;
  // A preset (userId null) or a user's custom exercise; returns its id.
  addExercise(entry: { userId: string | null; name?: string; muscleGroup?: string }): string;
};

export function makeFakeRoutineDeps(): FakeRoutineDeps {
  const state: FakeRoutineState = {
    routines: [],
    entries: [],
    catalog: new Map(),
    recentExerciseIds: new Map(),
  };
  // Strictly increasing timestamps, so "newest first" is deterministic.
  let tick = Date.parse("2026-01-01T00:00:00Z");
  const nextTime = () => new Date((tick += 1000));

  const owned = (userId: string, routineId: string) =>
    state.routines.find((r) => r.id === routineId && r.user_id === userId);
  const entriesOf = (userId: string, routineId: string) =>
    state.entries
      .filter((e) => e.routine_id === routineId && e.user_id === userId)
      .sort((a, b) => a.position - b.position);
  const ownEntry = (userId: string, id: string) =>
    state.entries.find((e) => e.id === id && e.user_id === userId);
  const exerciseOf = (id: string) => {
    const ex = state.catalog.get(id);
    if (!ex) throw new Error(`fake: unknown exercise ${id}`);
    return ex;
  };

  const routines: RoutineDeps["routines"] = {
    async list(userId) {
      return state.routines
        .filter((r) => r.user_id === userId)
        .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
        .map((r) => toListItem({ ...r }, entriesOf(userId, r.id).map((e) => exerciseOf(e.exercise_id).name)));
    },

    async create(userId, routine) {
      const now = nextTime();
      const row: Routine = {
        id: randomUUID(),
        user_id: userId,
        name: routine.name,
        notes: routine.notes,
        created_at: now,
        updated_at: now,
      };
      state.routines.push(row);
      return { ...row };
    },

    async delete(userId, routineId) {
      if (!owned(userId, routineId)) return;
      state.routines = state.routines.filter((r) => r.id !== routineId);
      state.entries = state.entries.filter((e) => e.routine_id !== routineId);
    },

    async findWithExercises(userId, routineId) {
      const routine = owned(userId, routineId);
      if (!routine) return null;
      const exercises = entriesOf(userId, routineId).map((e) => {
        const ex = exerciseOf(e.exercise_id);
        return { ...e, exercise: { id: ex.id, name: ex.name, muscle_group: ex.muscle_group } };
      });
      return { routine: { ...routine }, exercises };
    },

    async isOwned(userId, routineId) {
      return owned(userId, routineId) !== undefined;
    },

    async maxPosition(userId, routineId) {
      const list = entriesOf(userId, routineId);
      return list.length > 0 ? list[list.length - 1].position : null;
    },

    async insertExercise(userId, entry) {
      // unique(routine_id, position)
      if (state.entries.some((e) => e.routine_id === entry.routineId && e.position === entry.position)) {
        throw new Error("fake: duplicate position in routine");
      }
      const row: RoutineExercise = {
        id: randomUUID(),
        routine_id: entry.routineId,
        user_id: userId,
        exercise_id: entry.exerciseId,
        position: entry.position,
        target_sets: entry.targetSets,
        target_reps_min: null,
        target_reps_max: null,
      };
      state.entries.push(row);
      return { ...row };
    },

    async removeExercise(userId, routineExerciseId) {
      state.entries = state.entries.filter((e) => !(e.id === routineExerciseId && e.user_id === userId));
    },

    async siblingsOf(userId, routineExerciseId) {
      const entry = ownEntry(userId, routineExerciseId);
      if (!entry) return null;
      return entriesOf(userId, entry.routine_id).map((e) => ({ id: e.id, position: e.position }));
    },

    async swapPositions(userId, a, b) {
      // All or nothing, like the adapter's transaction.
      const rowA = ownEntry(userId, a.id);
      const rowB = ownEntry(userId, b.id);
      if (!rowA || !rowB) throw new Error("fake: routine exercise not found");
      rowA.position = b.position;
      rowB.position = a.position;
    },

    async updateTargetSets(userId, routineExerciseId, targetSets) {
      const entry = ownEntry(userId, routineExerciseId);
      if (!entry) return false;
      entry.target_sets = targetSets;
      return true;
    },

    async updateRepRange(userId, routineExerciseId, repRange) {
      const entry = ownEntry(userId, routineExerciseId);
      if (!entry) return false;
      entry.target_reps_min = repRange?.min ?? null;
      entry.target_reps_max = repRange?.max ?? null;
      return true;
    },

    async targets(userId, routineId) {
      return Object.fromEntries(
        entriesOf(userId, routineId).map((e) => [
          e.exercise_id,
          { targetSets: e.target_sets, repRange: toRepRange(e.target_reps_min, e.target_reps_max) },
        ])
      );
    },
  };

  const catalog: RoutineDeps["catalog"] = {
    async isVisible(userId, exerciseId) {
      const ex = state.catalog.get(exerciseId);
      return ex !== undefined && (ex.user_id === null || ex.user_id === userId);
    },
    async list(userId) {
      return [...state.catalog.values()]
        .filter((ex) => ex.user_id === null || ex.user_id === userId)
        .map(({ id, name, muscle_group, is_preset }) => ({ id, name, muscle_group, is_preset }));
    },
    async recentIds(userId) {
      return state.recentExerciseIds.get(userId) ?? [];
    },
  };

  return {
    routines,
    catalog,
    state,
    addExercise({ userId, name, muscleGroup }) {
      const id = randomUUID();
      state.catalog.set(id, {
        id,
        user_id: userId,
        name: name ?? `Exercise ${state.catalog.size + 1}`,
        muscle_group: muscleGroup ?? "Chest",
        is_preset: userId === null,
      });
      return id;
    },
  };
}
