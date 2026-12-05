import type { PrismaClient } from "@prisma/client";
import { listExercises, listRecentExerciseIds } from "@/lib/exercises/service";
import { getWeightSteps } from "@/lib/exercises/settings";
import { getRoutineTargets, type RoutineTarget } from "@/lib/routines/service";
import {
  addExerciseToSessionForUser,
  getPriorPr,
  getPriorPrs,
  getRecentSessionSets,
} from "./service";
import { buildLoggingExercises } from "./logging-view";

// Everything the logging screen (/log/[sessionId]) needs, scoped to the caller. Returns null when
// the session doesn't exist or isn't theirs (the page turns that into a 404).
export async function getLoggingView(db: PrismaClient, userId: string, sessionId: string) {
  // The session header, its exercises, and the exercise catalog are independent: one parallel
  // round. The session/exercise queries filter by user_id (isolation is enforced here, not RLS).
  const [session, sessionExercises, availableExercises, recentExerciseIds] = await Promise.all([
    db.sessions.findFirst({
      where: { id: sessionId, user_id: userId },
      include: { routines: { select: { name: true } } },
    }),
    db.session_exercises.findMany({
      where: { session_id: sessionId, user_id: userId },
      orderBy: { position: "asc" },
      include: { exercises: { select: { id: true, name: true, muscle_group: true } }, sets: true },
    }),
    listExercises(db, userId),
    listRecentExerciseIds(db, userId),
  ]);
  if (!session) return null;

  // Second parallel round: per-exercise history for the exercises already in the session.
  const exerciseIds = [...new Set(sessionExercises.map((se) => se.exercise_id))];
  const [priorPrs, recentSessions, routineTargets, weightSteps] = await Promise.all([
    getPriorPrs(db, userId, exerciseIds),
    getRecentSessionSets(db, userId, exerciseIds, sessionId),
    session.routine_id
      ? getRoutineTargets(db, userId, session.routine_id)
      : Promise.resolve({} as Record<string, RoutineTarget>),
    getWeightSteps(db, userId, exerciseIds),
  ]);

  return {
    session: {
      name: session.name,
      routineName: session.routines?.name ?? null,
      startedAt: session.started_at.toISOString(),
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

// Adds an exercise mid-session and returns it with the history the logging card shows right away
// (PR, last sessions, weight step). The target is computed client-side from recentSessions.
export async function addExerciseToSessionWithContext(
  db: PrismaClient,
  userId: string,
  sessionId: string,
  exerciseId: string
) {
  const sessionExercise = await addExerciseToSessionForUser(db, userId, sessionId, exerciseId);
  const [pr, recent, steps] = await Promise.all([
    getPriorPr(db, userId, exerciseId),
    getRecentSessionSets(db, userId, [exerciseId], sessionId),
    getWeightSteps(db, userId, [exerciseId]),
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
