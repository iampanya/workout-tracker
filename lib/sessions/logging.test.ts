import "dotenv/config";
import { describe, it, expect } from "vitest";
import { createTestUser } from "@/lib/test-helpers";
import { prisma } from "@/lib/db";
import { createCustomExerciseForUser } from "@/lib/exercises/service";
import {
  createRoutineForUser,
  addExerciseToRoutineForUser,
  updateRoutineExerciseRepRangeForUser,
} from "@/lib/routines/service";
import {
  startSessionForUser,
  addExerciseToSessionForUser,
  logSetForUser,
  finishSessionForUser,
} from "./service";
import { getLoggingView, addExerciseToSessionWithContext } from "./logging";

function uniqueName(label: string) {
  return `${label} ${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function newExercise(userId: string, label: string) {
  return createCustomExerciseForUser(prisma, userId, { name: uniqueName(label), muscleGroup: "Chest" });
}

// A completed session for one exercise with the given working sets.
async function completedSession(
  userId: string,
  exerciseId: string,
  sessionDate: string,
  sets: { weightKg: number; reps: number }[]
) {
  const session = await startSessionForUser(prisma, userId, { sessionDate });
  const se = await addExerciseToSessionForUser(prisma, userId, session.id, exerciseId);
  for (const s of sets) {
    await logSetForUser(prisma, userId, { sessionExerciseId: se.id, ...s, isWarmup: false });
  }
  await finishSessionForUser(prisma, userId, session.id);
  return session;
}

describe("getLoggingView", () => {
  it("returns the session's exercises in position order with sets, PR, history, and target", async () => {
    const { userId } = await createTestUser();
    const first = await newExercise(userId, "Logging First");
    const second = await newExercise(userId, "Logging Second");
    await completedSession(userId, first.id, "2026-01-01", [{ weightKg: 60, reps: 12 }]);
    await completedSession(userId, first.id, "2026-01-04", [{ weightKg: 60, reps: 12 }]);

    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-07", name: "Push" });
    const seFirst = await addExerciseToSessionForUser(prisma, userId, session.id, first.id);
    await addExerciseToSessionForUser(prisma, userId, session.id, second.id);
    await logSetForUser(prisma, userId, { sessionExerciseId: seFirst.id, weightKg: 62.5, reps: 8, isWarmup: false });
    await logSetForUser(prisma, userId, { sessionExerciseId: seFirst.id, weightKg: 40, reps: 10, isWarmup: true });

    const view = await getLoggingView(prisma, userId, session.id);
    expect(view).not.toBeNull();
    expect(view!.session).toEqual({
      name: "Push",
      routineName: null,
      startedAt: session.started_at.toISOString(),
      notes: null,
    });
    expect(view!.exercises.map((e) => e.exerciseId)).toEqual([first.id, second.id]);

    const [a, b] = view!.exercises;
    expect(a.sets.map((s) => [s.set_number, s.weight_kg, s.is_warmup])).toEqual([
      [1, 62.5, false],
      [2, 40, true],
    ]);
    // exercise_prs covers every logged working set (this in-progress one included), so the
    // heaviest is 62.5 × 8; the warmup never counts.
    expect(a.pr).toEqual({ weightKg: 62.5, reps: 8 });
    expect(a.recentSessions.map((r) => r.sessionDate)).toEqual(["2026-01-04", "2026-01-01"]);
    expect(a.lastSession?.sessionDate).toBe("2026-01-04");
    expect(a.target).not.toBeNull();
    expect(b.sets).toEqual([]);
    expect(b.pr).toBeNull();
    expect(b.target).toBeNull();
    expect(view!.availableExercises.some((e) => e.id === first.id)).toBe(true);
    expect(view!.recentExerciseIds).toContain(first.id);
  });

  it("uses the routine name and its rep range for a routine session", async () => {
    const { userId } = await createTestUser();
    const exercise = await newExercise(userId, "Logging Routine");
    const routine = await createRoutineForUser(prisma, userId, { name: uniqueName("Routine") });
    const re = await addExerciseToRoutineForUser(prisma, userId, { routineId: routine.id, exerciseId: exercise.id });
    await updateRoutineExerciseRepRangeForUser(prisma, userId, re.id, { repRange: { min: 5, max: 8 } });
    const session = await startSessionForUser(prisma, userId, { routineId: routine.id, sessionDate: "2026-01-07" });

    const view = await getLoggingView(prisma, userId, session.id);
    expect(view!.session.routineName).toBe(routine.name);
    expect(view!.exercises[0].repRange).toEqual({ min: 5, max: 8 });
  });

  it("returns null for another user's session", async () => {
    const owner = await createTestUser();
    const intruder = await createTestUser();
    const session = await startSessionForUser(prisma, owner.userId, { sessionDate: "2026-01-07" });

    expect(await getLoggingView(prisma, intruder.userId, session.id)).toBeNull();
  });
});

describe("addExerciseToSessionWithContext", () => {
  it("returns the new session exercise with its PR, recent sessions, and weight step", async () => {
    const { userId } = await createTestUser();
    const exercise = await newExercise(userId, "Context Add");
    await completedSession(userId, exercise.id, "2026-01-01", [{ weightKg: 50, reps: 10 }]);
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-07" });

    const added = await addExerciseToSessionWithContext(prisma, userId, session.id, exercise.id);
    expect(added.session_id).toBe(session.id);
    expect(added.exercise_id).toBe(exercise.id);
    expect(added.pr).toEqual({ weightKg: 50, reps: 10 });
    expect(added.lastSession?.sessionDate).toBe("2026-01-01");
    expect(added.recentSessions).toHaveLength(1);
    expect(added.weightStep).not.toBeNull();
  });

  it("returns no history for an exercise never done before", async () => {
    const { userId } = await createTestUser();
    const exercise = await newExercise(userId, "Context Fresh");
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-07" });

    const added = await addExerciseToSessionWithContext(prisma, userId, session.id, exercise.id);
    expect(added.pr).toBeNull();
    expect(added.lastSession).toBeNull();
    expect(added.recentSessions).toEqual([]);
  });

  it("rejects adding to another user's session", async () => {
    const owner = await createTestUser();
    const intruder = await createTestUser();
    const session = await startSessionForUser(prisma, owner.userId, { sessionDate: "2026-01-07" });
    const exercise = await newExercise(intruder.userId, "Context Intruder");

    await expect(
      addExerciseToSessionWithContext(prisma, intruder.userId, session.id, exercise.id)
    ).rejects.toThrow();
    const rows = await prisma.session_exercises.count({ where: { session_id: session.id } });
    expect(rows).toBe(0);
  });
});
