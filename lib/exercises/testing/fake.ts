// In-memory implementation of the exercises ports, for unit tests (npm test, no database). The
// catalog and weight-step store must behave like the Prisma adapter — repository.contract.ts runs
// the same cases against both, including per-user isolation. TrainingLog is a SQL read model
// (exercise_prs view, grouping, limits) proven by the DB tests; here it serves seeded data.

import { randomUUID } from "node:crypto";
import type { PrRecord } from "@/lib/pr";
import { isVisibleTo, type Exercise, type ExerciseHistorySet, type ExerciseStats } from "../model";
import type { ExerciseDeps } from "../ports";

type PerUser<T> = Map<string, T>;

export type FakeExerciseState = {
  exercises: Exercise[];
  // `${userId}:${exerciseId}` → custom step
  customSteps: Map<string, number>;
  loggedWeights: PerUser<Record<string, number[]>>;
  history: PerUser<Record<string, ExerciseHistorySet[]>>;
  prs: PerUser<Record<string, PrRecord>>;
  stats: PerUser<Record<string, ExerciseStats>>;
  recentIds: PerUser<string[]>;
};

export type FakeExerciseDeps = ExerciseDeps & {
  state: FakeExerciseState;
  addPreset(name: string, muscleGroup?: string | null): Exercise;
};

const stepKey = (userId: string, exerciseId: string) => `${userId}:${exerciseId}`;

export function makeFakeExerciseDeps(): FakeExerciseDeps {
  const state: FakeExerciseState = {
    exercises: [],
    customSteps: new Map(),
    loggedWeights: new Map(),
    history: new Map(),
    prs: new Map(),
    stats: new Map(),
    recentIds: new Map(),
  };
  const visible = (userId: string, id: string) =>
    state.exercises.find((e) => e.id === id && isVisibleTo(e, userId));

  function insert(row: Omit<Exercise, "id" | "created_at">): Exercise {
    // exercises_user_name_key: unique on (user_id, lower(name)), presets sharing one bucket.
    const clash = state.exercises.some(
      (e) => e.user_id === row.user_id && e.name.toLowerCase() === row.name.toLowerCase()
    );
    if (clash) throw new Error("fake: duplicate exercise name");
    const exercise: Exercise = { ...row, id: randomUUID(), created_at: new Date() };
    state.exercises.push(exercise);
    return { ...exercise };
  }

  const exercises: ExerciseDeps["exercises"] = {
    async listVisible(userId, options = {}) {
      return state.exercises
        .filter((e) => isVisibleTo(e, userId) && (options.includeArchived || !e.is_archived))
        .sort(
          (a, b) =>
            (a.muscle_group ?? "").localeCompare(b.muscle_group ?? "") || a.name.localeCompare(b.name)
        )
        .map(({ id, name, muscle_group, is_preset }) => ({ id, name, muscle_group, is_preset }));
    },
    async findVisible(userId, exerciseId) {
      const e = visible(userId, exerciseId);
      return e ? { name: e.name, muscle_group: e.muscle_group } : null;
    },
    async create(userId, exercise) {
      return insert({
        user_id: userId,
        name: exercise.name,
        muscle_group: exercise.muscleGroup,
        is_preset: false,
        is_archived: false,
      });
    },
    async archive(userId, exerciseId) {
      const e = state.exercises.find((row) => row.id === exerciseId && row.user_id === userId);
      if (!e) return false;
      e.is_archived = true;
      return true;
    },
  };

  const weightSteps: ExerciseDeps["weightSteps"] = {
    async inputs(userId, ids) {
      const logged = state.loggedWeights.get(userId) ?? {};
      return {
        exercises: ids
          .map((id) => visible(userId, id))
          .filter((e): e is Exercise => e !== undefined)
          .map((e) => ({ id: e.id, muscle_group: e.muscle_group })),
        customKg: Object.fromEntries(
          ids.flatMap((id) => {
            const kg = state.customSteps.get(stepKey(userId, id));
            return kg === undefined ? [] : [[id, kg]];
          })
        ),
        loggedWeights: Object.fromEntries(ids.filter((id) => logged[id]).map((id) => [id, [...logged[id]]])),
      };
    },
    async setCustom(userId, exerciseId, weightStepKg) {
      state.customSteps.set(stepKey(userId, exerciseId), weightStepKg);
    },
    async clearCustom(userId, exerciseId) {
      state.customSteps.delete(stepKey(userId, exerciseId));
    },
  };

  const log: ExerciseDeps["log"] = {
    async history(userId, exerciseId) {
      return [...(state.history.get(userId)?.[exerciseId] ?? [])];
    },
    async pr(userId, exerciseId) {
      return state.prs.get(userId)?.[exerciseId] ?? null;
    },
    async stats(userId) {
      return { ...(state.stats.get(userId) ?? {}) };
    },
    async recentIds(userId, limit) {
      return (state.recentIds.get(userId) ?? []).slice(0, limit);
    },
  };

  return {
    exercises,
    weightSteps,
    log,
    state,
    addPreset(name, muscleGroup = "Chest") {
      return insert({ user_id: null, name, muscle_group: muscleGroup, is_preset: true, is_archived: false });
    },
  };
}
