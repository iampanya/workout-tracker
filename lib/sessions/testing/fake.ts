// In-memory implementation of the sessions ports, for unit tests (npm test, no database). It
// must behave like the Prisma adapter — repository.contract.ts runs the same cases against both,
// including per-user isolation. Things only SQL can show (constraints, the exercise_prs view,
// ranking edge cases) are covered by prisma-adapter.test.ts instead.

import { randomUUID } from "node:crypto";
import { isBetterSet, type PrRecord } from "@/lib/pr";
import type { WeightStep } from "@/lib/insights/progression";
import type { LastSession } from "../last-session";
import type { SessionExercise, SessionPr, SetEntry, WorkoutSession } from "../model";
import type { CatalogExercise, RoutineTarget, SessionDeps } from "../ports";

type CatalogEntry = CatalogExercise & { user_id: string | null };
type RoutineEntry = {
  user_id: string;
  exercises: { exerciseId: string; position: number }[];
  targets: Record<string, RoutineTarget>;
};

export type FakeSessionState = {
  sessions: WorkoutSession[];
  sessionExercises: SessionExercise[];
  sets: SetEntry[];
  catalog: Map<string, CatalogEntry>;
  routines: Map<string, RoutineEntry>;
  recentExerciseIds: Map<string, string[]>;
  weightSteps: Map<string, Record<string, WeightStep>>;
  now: Date;
};

export type FakeSessionDeps = SessionDeps & {
  state: FakeSessionState;
  addExercise(entry: { userId: string | null; name?: string; muscleGroup?: string }): string;
  addRoutine(
    userId: string,
    exerciseIds: string[],
    targets?: Record<string, RoutineTarget>
  ): string;
};

function bestWorkingSet(sets: SetEntry[]): PrRecord | null {
  let best: PrRecord | null = null;
  for (const s of sets) {
    if (s.is_warmup) continue;
    const candidate = { weightKg: s.weight_kg, reps: s.reps };
    if (!best || isBetterSet(candidate, best)) best = candidate;
  }
  return best;
}

function notModelled(): never {
  throw new Error("Session read model is not modelled by the fake");
}

export function makeFakeSessionDeps(): FakeSessionDeps {
  const state: FakeSessionState = {
    sessions: [],
    sessionExercises: [],
    sets: [],
    catalog: new Map(),
    routines: new Map(),
    recentExerciseIds: new Map(),
    weightSteps: new Map(),
    now: new Date("2026-01-01T10:00:00Z"),
  };

  const ownedSession = (userId: string, id: string) =>
    state.sessions.find((s) => s.id === id && s.user_id === userId);
  const ownedSessionExercise = (userId: string, id: string) =>
    state.sessionExercises.find((se) => se.id === id && se.user_id === userId);
  const ownedSet = (userId: string, id: string) =>
    state.sets.find((s) => s.id === id && s.user_id === userId);
  const isVisible = (userId: string, exerciseId: string) => {
    const e = state.catalog.get(exerciseId);
    return e !== undefined && (e.user_id === null || e.user_id === userId);
  };
  // Deletes cascade like the foreign keys: session → session_exercises → sets.
  const deleteSessionExercises = (ids: Set<string>) => {
    state.sessionExercises = state.sessionExercises.filter((se) => !ids.has(se.id));
    state.sets = state.sets.filter((s) => !ids.has(s.session_exercise_id));
  };
  const priorPr = (userId: string, exerciseId: string) =>
    bestWorkingSet(state.sets.filter((s) => s.user_id === userId && s.exercise_id === exerciseId));

  const deps: FakeSessionDeps = {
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

    addRoutine(userId, exerciseIds, targets = {}) {
      const id = randomUUID();
      state.routines.set(id, {
        user_id: userId,
        exercises: exerciseIds.map((exerciseId, position) => ({ exerciseId, position })),
        targets,
      });
      return id;
    },

    sessions: {
      async create(userId, session, exercises) {
        const created: WorkoutSession = {
          id: randomUUID(),
          user_id: userId,
          routine_id: session.routineId,
          name: session.name,
          session_date: new Date(session.sessionDate),
          started_at: new Date(state.now),
          completed_at: null,
          notes: null,
        };
        state.sessions.push(created);
        for (const e of exercises) {
          state.sessionExercises.push({
            id: randomUUID(),
            session_id: created.id,
            user_id: userId,
            exercise_id: e.exerciseId,
            position: e.position,
            notes: null,
          });
        }
        return { ...created };
      },
      async isOwned(userId, sessionId) {
        return ownedSession(userId, sessionId) !== undefined;
      },
      async maxExercisePosition(userId, sessionId) {
        const positions = state.sessionExercises
          .filter((se) => se.session_id === sessionId && se.user_id === userId)
          .map((se) => se.position);
        return positions.length > 0 ? Math.max(...positions) : null;
      },
      async insertExercise(userId, sessionId, exerciseId, position) {
        const row: SessionExercise = {
          id: randomUUID(),
          session_id: sessionId,
          user_id: userId,
          exercise_id: exerciseId,
          position,
          notes: null,
        };
        state.sessionExercises.push(row);
        return { ...row };
      },
      async deleteExercise(userId, sessionExerciseId) {
        if (!ownedSessionExercise(userId, sessionExerciseId)) return false;
        deleteSessionExercises(new Set([sessionExerciseId]));
        return true;
      },
      async exerciseSetCounts(userId, sessionId) {
        return state.sessionExercises
          .filter((se) => se.session_id === sessionId && se.user_id === userId)
          .map((se) => state.sets.filter((s) => s.session_exercise_id === se.id).length);
      },
      async complete(userId, sessionId, at) {
        const session = ownedSession(userId, sessionId);
        if (session) session.completed_at = new Date(at);
      },
      async delete(userId, sessionId) {
        if (!ownedSession(userId, sessionId)) return;
        state.sessions = state.sessions.filter((s) => s.id !== sessionId);
        deleteSessionExercises(
          new Set(state.sessionExercises.filter((se) => se.session_id === sessionId).map((se) => se.id))
        );
      },
      async updateNotes(userId, sessionId, notes) {
        const session = ownedSession(userId, sessionId);
        if (!session) return false;
        session.notes = notes;
        return true;
      },
    },

    sets: {
      async exerciseOfSessionExercise(userId, sessionExerciseId) {
        return ownedSessionExercise(userId, sessionExerciseId)?.exercise_id ?? null;
      },
      async exerciseOfSet(userId, setId) {
        return ownedSet(userId, setId)?.exercise_id ?? null;
      },
      async maxSetNumber(userId, sessionExerciseId) {
        const numbers = state.sets
          .filter((s) => s.session_exercise_id === sessionExerciseId && s.user_id === userId)
          .map((s) => s.set_number);
        return numbers.length > 0 ? Math.max(...numbers) : null;
      },
      async insert(userId, entry) {
        const clash = state.sets.some(
          (s) => s.session_exercise_id === entry.sessionExerciseId && s.set_number === entry.setNumber
        );
        if (clash) throw new Error("unique(session_exercise_id, set_number) violated");
        const set: SetEntry = {
          id: randomUUID(),
          session_exercise_id: entry.sessionExerciseId,
          user_id: userId,
          exercise_id: entry.exerciseId,
          set_number: entry.setNumber,
          weight_kg: entry.weightKg,
          reps: entry.reps,
          is_warmup: entry.isWarmup,
          created_at: new Date(state.now),
        };
        state.sets.push(set);
        return { ...set };
      },
      async update(userId, setId, values) {
        const set = ownedSet(userId, setId);
        if (!set) throw new Error("Record to update not found");
        set.weight_kg = values.weightKg;
        set.reps = values.reps;
        set.is_warmup = values.isWarmup;
        return { ...set };
      },
      async delete(userId, setId) {
        state.sets = state.sets.filter((s) => !(s.id === setId && s.user_id === userId));
      },
    },

    history: {
      async priorPr(userId, exerciseId) {
        return priorPr(userId, exerciseId);
      },
      async priorPrs(userId, exerciseIds) {
        const result: Record<string, PrRecord> = {};
        for (const id of exerciseIds) {
          const pr = priorPr(userId, id);
          if (pr) result[id] = pr;
        }
        return result;
      },
      async recentSessionSets(userId, exerciseIds, excludeSessionId) {
        const result: Record<string, LastSession[]> = {};
        const completed = state.sessions
          .filter((s) => s.user_id === userId && s.completed_at !== null && s.id !== excludeSessionId)
          .sort(
            (a, b) =>
              b.session_date.getTime() - a.session_date.getTime() ||
              b.completed_at!.getTime() - a.completed_at!.getTime() ||
              a.id.localeCompare(b.id)
          );
        for (const exerciseId of exerciseIds) {
          const sessions: LastSession[] = [];
          for (const session of completed) {
            const entries = state.sessionExercises
              .filter((se) => se.session_id === session.id && se.exercise_id === exerciseId)
              .sort((a, b) => a.position - b.position);
            if (entries.length === 0) continue;
            const sets = entries.flatMap((se) =>
              state.sets
                .filter((s) => s.session_exercise_id === se.id)
                .sort((a, b) => a.set_number - b.set_number)
                .map((s) => ({ weight_kg: s.weight_kg, reps: s.reps, is_warmup: s.is_warmup }))
            );
            sessions.push({ sessionDate: session.session_date.toISOString().slice(0, 10), sets });
            if (sessions.length === 2) break;
          }
          if (sessions.length > 0) result[exerciseId] = sessions;
        }
        return result;
      },
      async sessionPrs(userId, sessionId) {
        const session = ownedSession(userId, sessionId);
        if (!session) return [];
        const earlier = new Set(
          state.sessions
            .filter((s) => s.user_id === userId && s.id !== sessionId && s.started_at < session.started_at)
            .map((s) => s.id)
        );
        const sessionOf = new Map(state.sessionExercises.map((se) => [se.id, se.session_id]));
        const userSets = state.sets.filter((s) => s.user_id === userId);
        const exerciseIds = [
          ...new Set(
            userSets
              .filter((s) => sessionOf.get(s.session_exercise_id) === sessionId)
              .map((s) => s.exercise_id)
          ),
        ];
        const prs: SessionPr[] = [];
        for (const exerciseId of exerciseIds) {
          const sets = userSets.filter((s) => s.exercise_id === exerciseId);
          const best = bestWorkingSet(sets.filter((s) => sessionOf.get(s.session_exercise_id) === sessionId));
          const prior = bestWorkingSet(sets.filter((s) => earlier.has(sessionOf.get(s.session_exercise_id)!)));
          const name = state.catalog.get(exerciseId)?.name;
          if (best && prior && name && isBetterSet(best, prior)) {
            prs.push({ exerciseId, exerciseName: name, ...best });
          }
        }
        return prs.sort((a, b) => b.weightKg - a.weightKg || b.reps - a.reps);
      },
    },

    logging: {
      async sessionHeader(userId, sessionId) {
        const session = ownedSession(userId, sessionId);
        if (!session) return null;
        return {
          routineId: session.routine_id,
          name: session.name,
          routineName: null,
          startedAt: session.started_at,
          notes: session.notes,
        };
      },
      async sessionExercisesWithSets(userId, sessionId) {
        return state.sessionExercises
          .filter((se) => se.session_id === sessionId && se.user_id === userId)
          .sort((a, b) => a.position - b.position)
          .map((se) => {
            const exercise = state.catalog.get(se.exercise_id);
            return {
              id: se.id,
              exercise_id: se.exercise_id,
              exercises: { name: exercise?.name ?? "", muscle_group: exercise?.muscle_group ?? null },
              sets: state.sets.filter((s) => s.session_exercise_id === se.id).map((s) => ({ ...s })),
            };
          });
      },
    },

    catalog: {
      async isVisible(userId, exerciseId) {
        return isVisible(userId, exerciseId);
      },
      async list(userId) {
        return [...state.catalog.values()]
          .filter((e) => isVisible(userId, e.id))
          .map(({ id, name, muscle_group, is_preset }) => ({ id, name, muscle_group, is_preset }));
      },
      async recentIds(userId) {
        return state.recentExerciseIds.get(userId) ?? [];
      },
    },

    routines: {
      async exercisesFor(userId, routineId) {
        const routine = state.routines.get(routineId);
        if (!routine || routine.user_id !== userId) {
          throw new Error("Routine not found or not owned by user");
        }
        return routine.exercises.map((e) => ({ ...e }));
      },
      async targets(userId, routineId) {
        const routine = state.routines.get(routineId);
        return routine && routine.user_id === userId ? { ...routine.targets } : {};
      },
    },

    weightSteps: {
      async forExercises(userId, exerciseIds) {
        const steps = state.weightSteps.get(userId) ?? {};
        return Object.fromEntries(exerciseIds.filter((id) => steps[id]).map((id) => [id, steps[id]]));
      },
    },

    // The read side is pure SQL, tested against the database only (read-model.db.test.ts).
    readModel: {
      inProgress: notModelled,
      completedList: notModelled,
      detail: notModelled,
      previousRoutineRun: notModelled,
    },

    clock: {
      now: () => new Date(state.now),
    },
  };
  return deps;
}
