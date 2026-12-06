// Sessions use cases: fn(deps, userId, cmd). Commands arrive already parsed (the server action
// runs the zod schema), and every outside dependency comes in through `deps` (ports.ts), so these
// run against the in-memory fake in unit tests and against Prisma in the app.

import type { z } from "zod";
import type {
  logSetSchema,
  startSessionSchema,
  updateSessionNotesSchema,
  updateSetSchema,
} from "@/lib/validation";
import type { PrRecord } from "@/lib/pr";
import type { WeightStep } from "@/lib/insights/progression";
import type { LastSession } from "./last-session";
import { buildLoggingExercises } from "./logging-view";
import {
  SESSION_ERRORS,
  assertCanFinish,
  isPrSet,
  nextPosition,
  nextSetNumber,
  normalizeNotes,
  type CompletedSessionListItem,
  type InProgressSession,
  type PreviousSessionComparison,
  type SessionDetail,
  type SessionExercise,
  type SessionPr,
  type SetEntry,
  type WorkoutSession,
} from "./model";
import type { RoutineTarget, SessionDeps } from "./ports";

export type StartSessionCmd = z.infer<typeof startSessionSchema>;
export type LogSetCmd = z.infer<typeof logSetSchema>;
export type UpdateSetCmd = z.infer<typeof updateSetSchema>;
export type UpdateNotesCmd = z.infer<typeof updateSessionNotesSchema>;

export async function startSession(
  deps: Pick<SessionDeps, "sessions" | "routines">,
  userId: string,
  cmd: StartSessionCmd
): Promise<WorkoutSession> {
  // Read the routine BEFORE inserting (exercisesFor throws if it isn't the caller's), so no
  // orphaned session can reference another user's routine.
  const exercises = cmd.routineId ? await deps.routines.exercisesFor(userId, cmd.routineId) : [];
  return deps.sessions.create(
    userId,
    { routineId: cmd.routineId ?? null, name: cmd.name ?? null, sessionDate: cmd.sessionDate },
    exercises
  );
}

export async function addExercise(
  deps: Pick<SessionDeps, "sessions" | "catalog">,
  userId: string,
  sessionId: string,
  exerciseId: string
): Promise<SessionExercise> {
  // The new row carries the caller's user_id, but that alone doesn't prove the session is theirs.
  if (!(await deps.sessions.isOwned(userId, sessionId))) {
    throw new Error(SESSION_ERRORS.sessionNotFound);
  }
  if (!(await deps.catalog.isVisible(userId, exerciseId))) {
    throw new Error(SESSION_ERRORS.exerciseNotVisible);
  }
  const position = nextPosition(await deps.sessions.maxExercisePosition(userId, sessionId));
  return deps.sessions.insertExercise(userId, sessionId, exerciseId, position);
}

export type AddedSessionExercise = SessionExercise & {
  pr: PrRecord | null;
  lastSession: LastSession | null;
  recentSessions: LastSession[];
  weightStep: WeightStep | null;
};

// Adds an exercise mid-session and returns it with the history the logging card shows right away
// (PR, last sessions, weight step). The target is computed client-side from recentSessions.
export async function addExerciseWithContext(
  deps: Pick<SessionDeps, "sessions" | "catalog" | "history" | "weightSteps">,
  userId: string,
  sessionId: string,
  exerciseId: string
): Promise<AddedSessionExercise> {
  const sessionExercise = await addExercise(deps, userId, sessionId, exerciseId);
  const [pr, recent, steps] = await Promise.all([
    deps.history.priorPr(userId, exerciseId),
    deps.history.recentSessionSets(userId, [exerciseId], sessionId),
    deps.weightSteps.forExercises(userId, [exerciseId]),
  ]);
  const recentSessions = recent[exerciseId] ?? [];
  return {
    ...sessionExercise,
    pr,
    lastSession: recentSessions[0] ?? null,
    recentSessions,
    weightStep: steps[exerciseId] ?? null,
  };
}

export async function removeExercise(
  deps: Pick<SessionDeps, "sessions">,
  userId: string,
  sessionExerciseId: string
): Promise<void> {
  if (!(await deps.sessions.deleteExercise(userId, sessionExerciseId))) {
    throw new Error(SESSION_ERRORS.exerciseNotOwned);
  }
}

export type LoggedSet = { set: SetEntry; isPr: boolean };

export async function logSet(
  deps: Pick<SessionDeps, "sets" | "history">,
  userId: string,
  cmd: LogSetCmd
): Promise<LoggedSet> {
  const exerciseId = await deps.sets.exerciseOfSessionExercise(userId, cmd.sessionExerciseId);
  if (!exerciseId) throw new Error(SESSION_ERRORS.sessionExerciseNotFound);

  // A warmup can't be a PR, so it skips the lookup.
  const priorPr = cmd.isWarmup ? null : await deps.history.priorPr(userId, exerciseId);
  const setNumber = nextSetNumber(await deps.sets.maxSetNumber(userId, cmd.sessionExerciseId));
  const set = await deps.sets.insert(userId, {
    sessionExerciseId: cmd.sessionExerciseId,
    exerciseId,
    setNumber,
    weightKg: cmd.weightKg,
    reps: cmd.reps,
    isWarmup: cmd.isWarmup,
  });
  return { set, isPr: isPrSet(cmd, priorPr) };
}

export async function updateSet(
  deps: Pick<SessionDeps, "sets" | "history">,
  userId: string,
  setId: string,
  cmd: UpdateSetCmd
): Promise<LoggedSet> {
  const exerciseId = await deps.sets.exerciseOfSet(userId, setId);
  if (!exerciseId) throw new Error(SESSION_ERRORS.setNotFound);

  // Read before the update, so the prior record still includes this set's old values — a save
  // that doesn't improve on them (e.g. an unchanged edit of the record set) isn't a new PR.
  const priorPr = cmd.isWarmup ? null : await deps.history.priorPr(userId, exerciseId);
  const set = await deps.sets.update(userId, setId, cmd);
  return { set, isPr: isPrSet(cmd, priorPr) };
}

export async function deleteSet(
  deps: Pick<SessionDeps, "sets">,
  userId: string,
  setId: string
): Promise<void> {
  await deps.sets.delete(userId, setId);
}

export async function finishSession(
  deps: Pick<SessionDeps, "sessions" | "clock">,
  userId: string,
  sessionId: string
): Promise<void> {
  assertCanFinish(await deps.sessions.exerciseSetCounts(userId, sessionId));
  await deps.sessions.complete(userId, sessionId, deps.clock.now());
}

// Discarding an in-progress workout and deleting a finished one are the same cascade.
export async function discardSession(
  deps: Pick<SessionDeps, "sessions">,
  userId: string,
  sessionId: string
): Promise<void> {
  await deps.sessions.delete(userId, sessionId);
}

export async function updateNotes(
  deps: Pick<SessionDeps, "sessions">,
  userId: string,
  sessionId: string,
  cmd: UpdateNotesCmd
): Promise<void> {
  if (!(await deps.sessions.updateNotes(userId, sessionId, normalizeNotes(cmd.notes)))) {
    throw new Error(SESSION_ERRORS.sessionNotFound);
  }
}

export async function getSessionPrs(
  deps: Pick<SessionDeps, "history">,
  userId: string,
  sessionId: string
): Promise<SessionPr[]> {
  return deps.history.sessionPrs(userId, sessionId);
}

// Everything the logging screen (/log/[sessionId]) needs, scoped to the caller. Returns null when
// the session doesn't exist or isn't theirs (the page turns that into a 404).
export async function getLoggingView(
  deps: Pick<SessionDeps, "logging" | "catalog" | "history" | "routines" | "weightSteps">,
  userId: string,
  sessionId: string
) {
  // The session header, its exercises, and the exercise catalog are independent: one round.
  const [session, sessionExercises, availableExercises, recentExerciseIds] = await Promise.all([
    deps.logging.sessionHeader(userId, sessionId),
    deps.logging.sessionExercisesWithSets(userId, sessionId),
    deps.catalog.list(userId),
    deps.catalog.recentIds(userId),
  ]);
  if (!session) return null;

  // Second round: per-exercise history for the exercises already in the session.
  const exerciseIds = [...new Set(sessionExercises.map((se) => se.exercise_id))];
  const [priorPrs, recentSessions, routineTargets, weightSteps] = await Promise.all([
    deps.history.priorPrs(userId, exerciseIds),
    deps.history.recentSessionSets(userId, exerciseIds, sessionId),
    session.routineId
      ? deps.routines.targets(userId, session.routineId)
      : Promise.resolve({} as Record<string, RoutineTarget>),
    deps.weightSteps.forExercises(userId, exerciseIds),
  ]);

  return {
    session: {
      name: session.name,
      routineName: session.routineName,
      startedAt: session.startedAt.toISOString(),
      notes: session.notes,
    },
    exercises: buildLoggingExercises({
      sessionExercises,
      priorPrs,
      recentSessions,
      routineTargets,
      weightSteps,
    }),
    availableExercises,
    recentExerciseIds,
  };
}

// ---- Read side (history, dashboard, layout) ----

export async function listInProgressSessions(
  deps: Pick<SessionDeps, "readModel">,
  userId: string
): Promise<InProgressSession[]> {
  return deps.readModel.inProgress(userId);
}

export async function listCompletedSessions(
  deps: Pick<SessionDeps, "readModel">,
  userId: string,
  page: { take?: number; skip?: number } = {}
): Promise<CompletedSessionListItem[]> {
  return deps.readModel.completedList(userId, page);
}

export async function getSessionDetail(
  deps: Pick<SessionDeps, "readModel">,
  userId: string,
  sessionId: string
): Promise<SessionDetail> {
  return deps.readModel.detail(userId, sessionId);
}

// The most recent earlier completed session of the same routine, so a finished workout can say
// "+8% vs last Push Day". Null for freeform sessions or the routine's first run.
export async function getPreviousRoutineSession(
  deps: Pick<SessionDeps, "readModel">,
  userId: string,
  sessionId: string
): Promise<PreviousSessionComparison | null> {
  return deps.readModel.previousRoutineRun(userId, sessionId);
}
