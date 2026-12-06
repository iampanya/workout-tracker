// Integration tests of the sessions use cases over the real Prisma adapter (formerly the
// service tests — same cases, now run through lib/sessions/testing/db-fixtures). Isolation of
// each repository method is also covered by repository.contract.ts.
import "dotenv/config";
import { describe, it, expect, beforeAll } from "vitest";
import { createTestUser } from "@/lib/test-helpers";
import { prisma } from "@/lib/db";
import {
  createRoutineForUser,
  addExerciseToRoutineForUser,
  updateRoutineExerciseRepRangeForUser,
} from "@/lib/routines/testing/db-fixtures";
import { createCustomExerciseForUser } from "@/lib/exercises/testing/db-fixtures";
import {
  startSessionForUser,
  addExerciseToSessionForUser,
  removeExerciseFromSessionForUser,
  logSetForUser,
  updateSetForUser,
  deleteSetForUser,
  finishSessionForUser,
  discardSessionForUser,
  getPriorPrs,
  getRecentSessionSets,
  updateSessionNotesForUser,
  getSessionPrs,
  getLoggingView,
  addExerciseToSessionWithContext,
} from "./testing/db-fixtures";

function uniqueExerciseName(label: string) {
  return `${label} ${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

describe("sessions service", () => {
  let userId: string;
  let benchId: string;
  let squatId: string;

  beforeAll(async () => {
    userId = (await createTestUser()).userId;

    const presets = await prisma.exercises.findMany({
      where: { is_preset: true },
      select: { id: true, name: true },
    });
    benchId = presets.find((e) => e.name === "Bench Press")!.id;
    squatId = presets.find((e) => e.name === "Squat")!.id;
  });

  it("snapshots a routine's exercises into the new session, preserving order", async () => {
    const routine = await createRoutineForUser(prisma, userId, { name: "Snapshot Test" });
    await addExerciseToRoutineForUser(prisma, userId, { routineId: routine.id, exerciseId: benchId });
    await addExerciseToRoutineForUser(prisma, userId, { routineId: routine.id, exerciseId: squatId });

    const session = await startSessionForUser(prisma, userId, {
      routineId: routine.id,
      sessionDate: "2026-01-05",
    });

    const sessionExercises = await prisma.session_exercises.findMany({
      where: { session_id: session.id },
      orderBy: { position: "asc" },
      select: { exercise_id: true, position: true },
    });

    expect(sessionExercises).toEqual([
      { exercise_id: benchId, position: 0 },
      { exercise_id: squatId, position: 1 },
    ]);
  });

  it("starts a freeform session with no exercises, and allows adding one ad hoc", async () => {
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-06" });
    const sessionExercise = await addExerciseToSessionForUser(prisma, userId, session.id, benchId);
    expect(sessionExercise.position).toBe(0);
  });

  it("rejects adding an exercise to another user's session", async () => {
    const victimSession = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-06" });
    const attacker = await createTestUser();

    await expect(
      addExerciseToSessionForUser(prisma, attacker.userId, victimSession.id, benchId)
    ).rejects.toThrow();

    const sessionExercises = await prisma.session_exercises.findMany({
      where: { session_id: victimSession.id },
      select: { id: true },
    });
    expect(sessionExercises).toEqual([]);
  });

  it("rejects starting a session with another user's routineId, leaving no orphaned session row", async () => {
    const owner = await createTestUser();
    const routine = await createRoutineForUser(prisma, owner.userId, { name: "Not Yours" });

    await expect(
      startSessionForUser(prisma, userId, { routineId: routine.id, sessionDate: "2026-01-06" })
    ).rejects.toThrow();

    const sessions = await prisma.sessions.findMany({
      where: { routine_id: routine.id },
      select: { id: true },
    });
    expect(sessions).toEqual([]);
  });

  it("marks the first logged set for a fresh exercise as a PR", async () => {
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("First Set Exercise"),
      muscleGroup: "Chest",
    });
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-07" });
    const sessionExercise = await addExerciseToSessionForUser(prisma, userId, session.id, exercise.id);

    const { isPr, set } = await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 100,
      reps: 5,
      isWarmup: false,
    });

    expect(isPr).toBe(true);
    expect(set.set_number).toBe(1);
  });

  it("does not mark a lighter set as a PR, and increments set_number within the exercise", async () => {
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Lighter Set Exercise"),
      muscleGroup: "Chest",
    });
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-08" });
    const sessionExercise = await addExerciseToSessionForUser(prisma, userId, session.id, exercise.id);

    await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 110,
      reps: 5,
      isWarmup: false,
    });
    const { isPr, set } = await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 90,
      reps: 5,
      isWarmup: false,
    });

    expect(isPr).toBe(false);
    expect(set.set_number).toBe(2);
  });

  it("marks more reps at the record weight as a PR, but not an exact tie", async () => {
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Rep PR Exercise"),
      muscleGroup: "Chest",
    });
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-08" });
    const sessionExercise = await addExerciseToSessionForUser(prisma, userId, session.id, exercise.id);
    const log = (weightKg: number, reps: number) =>
      logSetForUser(prisma, userId, {
        sessionExerciseId: sessionExercise.id,
        weightKg,
        reps,
        isWarmup: false,
      });

    await log(100, 5);
    expect((await log(100, 5)).isPr).toBe(false);
    expect((await log(100, 6)).isPr).toBe(true);
    expect((await log(95, 12)).isPr).toBe(false);
  });

  it("never counts a warmup set as a PR, nor toward future PR comparisons", async () => {
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Warmup Exercise"),
      muscleGroup: "Chest",
    });
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-09" });
    const sessionExercise = await addExerciseToSessionForUser(prisma, userId, session.id, exercise.id);

    const warmup = await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 500,
      reps: 5,
      isWarmup: true,
    });
    expect(warmup.isPr).toBe(false);

    const working = await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 150,
      reps: 5,
      isWarmup: false,
    });
    expect(working.isPr).toBe(true); // the 500kg warmup must not suppress this
  });

  it("recomputes PR live after a correction, with no stale cache", async () => {
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Correction Exercise"),
      muscleGroup: "Chest",
    });
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-10" });
    const sessionExercise = await addExerciseToSessionForUser(prisma, userId, session.id, exercise.id);

    const first = await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 120,
      reps: 5,
      isWarmup: false,
    });
    expect(first.isPr).toBe(true);

    await deleteSetForUser(prisma, userId, first.set.id);

    const after = await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 95,
      reps: 5,
      isWarmup: false,
    });
    expect(after.isPr).toBe(true); // the 120kg set was deleted, so this exercise has no prior history left
  });

  it("logs a new set after deleting a middle set, without a set_number collision", async () => {
    // Regression test: set_numbers [1,2,3], delete the middle one -> [1,3] remain.
    // A naive count(*)-based set_number calculation would compute set_number 3 for
    // the next insert, colliding with the unique(session_exercise_id, set_number)
    // constraint.
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Set Number Gap Exercise"),
      muscleGroup: "Chest",
    });
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-13" });
    const sessionExercise = await addExerciseToSessionForUser(prisma, userId, session.id, exercise.id);

    await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 60,
      reps: 5,
      isWarmup: false,
    });
    const second = await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 70,
      reps: 5,
      isWarmup: false,
    });
    await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 80,
      reps: 5,
      isWarmup: false,
    });

    await deleteSetForUser(prisma, userId, second.set.id);

    await expect(
      logSetForUser(prisma, userId, {
        sessionExerciseId: sessionExercise.id,
        weightKg: 90,
        reps: 5,
        isWarmup: false,
      })
    ).resolves.not.toThrow();
  });

  it("finishes a session by setting completed_at", async () => {
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Finish Complete"),
      muscleGroup: "Chest",
    });
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-11" });
    const sessionExercise = await addExerciseToSessionForUser(prisma, userId, session.id, exercise.id);
    await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 80,
      reps: 5,
      isWarmup: false,
    });
    await finishSessionForUser(prisma, userId, session.id);
    const finished = await prisma.sessions.findUnique({
      where: { id: session.id },
      select: { completed_at: true },
    });
    expect(finished!.completed_at).not.toBeNull();
  });

  it("refuses to finish a session with no exercises at all", async () => {
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-21" });
    await expect(finishSessionForUser(prisma, userId, session.id)).rejects.toThrow(
      /at least one exercise/i
    );
    const notFinished = await prisma.sessions.findUnique({
      where: { id: session.id },
      select: { completed_at: true },
    });
    expect(notFinished!.completed_at).toBeNull();
  });

  it("removes an exercise from a session, cascading its sets", async () => {
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Remove Exercise"),
      muscleGroup: "Chest",
    });
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-19" });
    const sessionExercise = await addExerciseToSessionForUser(prisma, userId, session.id, exercise.id);
    await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 70,
      reps: 8,
      isWarmup: false,
    });

    await removeExerciseFromSessionForUser(prisma, userId, sessionExercise.id);

    const remaining = await prisma.session_exercises.findMany({
      where: { id: sessionExercise.id },
      select: { id: true },
    });
    expect(remaining).toEqual([]);
    const sets = await prisma.sets.findMany({
      where: { session_exercise_id: sessionExercise.id },
      select: { id: true },
    });
    expect(sets).toEqual([]);
  });

  it("rejects removing another user's session exercise", async () => {
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-19" });
    const sessionExercise = await addExerciseToSessionForUser(prisma, userId, session.id, benchId);
    const attacker = await createTestUser();

    await expect(
      removeExerciseFromSessionForUser(prisma, attacker.userId, sessionExercise.id)
    ).rejects.toThrow();

    const rows = await prisma.session_exercises.findMany({
      where: { id: sessionExercise.id },
      select: { id: true },
    });
    expect(rows).toHaveLength(1);
  });

  it("refuses to finish while an exercise has no sets, and allows it once removed", async () => {
    const withSets = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Finish Guard With Sets"),
      muscleGroup: "Chest",
    });
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-20" });
    const withSetsSe = await addExerciseToSessionForUser(prisma, userId, session.id, withSets.id);
    await logSetForUser(prisma, userId, {
      sessionExerciseId: withSetsSe.id,
      weightKg: 60,
      reps: 5,
      isWarmup: false,
    });
    const emptySe = await addExerciseToSessionForUser(prisma, userId, session.id, benchId);

    await expect(finishSessionForUser(prisma, userId, session.id)).rejects.toThrow(
      /no sets/i
    );

    await removeExerciseFromSessionForUser(prisma, userId, emptySe.id);
    await expect(finishSessionForUser(prisma, userId, session.id)).resolves.not.toThrow();
  });

  it("discarding a session cascades to remove its sets", async () => {
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Discard Exercise"),
      muscleGroup: "Chest",
    });
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-12" });
    const sessionExercise = await addExerciseToSessionForUser(prisma, userId, session.id, exercise.id);
    await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 80,
      reps: 5,
      isWarmup: false,
    });

    await discardSessionForUser(prisma, userId, session.id);

    const sets = await prisma.sets.findMany({
      where: { session_exercise_id: sessionExercise.id },
      select: { id: true },
    });
    expect(sets).toEqual([]);
  });

  it("updates a set's weight and reps", async () => {
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Update Weight Exercise"),
      muscleGroup: "Chest",
    });
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-14" });
    const sessionExercise = await addExerciseToSessionForUser(prisma, userId, session.id, exercise.id);
    const logged = await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 60,
      reps: 8,
      isWarmup: false,
    });

    const { set } = await updateSetForUser(prisma, userId, logged.set.id, {
      weightKg: 65,
      reps: 6,
      isWarmup: false,
    });

    expect(Number(set.weight_kg)).toBe(65);
    expect(set.reps).toBe(6);
  });

  it("marks an edited set as a new PR when raised above the prior best", async () => {
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Edit To PR Exercise"),
      muscleGroup: "Back",
    });
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-15" });
    const sessionExercise = await addExerciseToSessionForUser(prisma, userId, session.id, exercise.id);
    await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 100,
      reps: 5,
      isWarmup: false,
    });
    const second = await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 90,
      reps: 5,
      isWarmup: false,
    });

    const { isPr } = await updateSetForUser(prisma, userId, second.set.id, {
      weightKg: 120,
      reps: 5,
      isWarmup: false,
    });

    expect(isPr).toBe(true);
  });

  it("batches PR lookups across multiple exercises, omitting exercises with no PR yet", async () => {
    const benchedExercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Batch PR Bench"),
      muscleGroup: "Chest",
    });
    const untouchedExercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Batch PR Untouched"),
      muscleGroup: "Legs",
    });
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-17" });
    const sessionExercise = await addExerciseToSessionForUser(
      prisma,
      userId,
      session.id,
      benchedExercise.id
    );
    await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 82.5,
      reps: 5,
      isWarmup: false,
    });

    const prs = await getPriorPrs(prisma, userId, [benchedExercise.id, untouchedExercise.id]);

    expect(prs).toEqual({ [benchedExercise.id]: { weightKg: 82.5, reps: 5 } });
  });

  it("returns an empty object when given no exercise ids", async () => {
    const prs = await getPriorPrs(prisma, userId, []);
    expect(prs).toEqual({});
  });

  it("does not leak another user's PR for the same exercise", async () => {
    const attacker = await createTestUser();
    const session = await startSessionForUser(prisma, attacker.userId, {
      sessionDate: "2026-01-18",
    });
    const sessionExercise = await addExerciseToSessionForUser(
      prisma,
      attacker.userId,
      session.id,
      benchId
    );
    await logSetForUser(prisma, attacker.userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 999,
      reps: 1,
      isWarmup: false,
    });

    const prs = await getPriorPrs(prisma, userId, [benchId]);

    expect(prs).toEqual({});
  });

  it("rejects updating another user's set", async () => {
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Foreign Update Exercise"),
      muscleGroup: "Legs",
    });
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-01-16" });
    const sessionExercise = await addExerciseToSessionForUser(prisma, userId, session.id, exercise.id);
    const logged = await logSetForUser(prisma, userId, {
      sessionExerciseId: sessionExercise.id,
      weightKg: 50,
      reps: 10,
      isWarmup: false,
    });
    const attacker = await createTestUser();

    await expect(
      updateSetForUser(prisma, attacker.userId, logged.set.id, {
        weightKg: 999,
        reps: 1,
        isWarmup: false,
      })
    ).rejects.toThrow();

    const row = await prisma.sets.findUnique({
      where: { id: logged.set.id },
      select: { weight_kg: true },
    });
    expect(Number(row!.weight_kg)).toBe(50);
  });
});

// Logs the given sets for one exercise in a new session and optionally finishes it.
async function seedSession(
  userId: string,
  exerciseId: string,
  date: string,
  sets: { weightKg: number; reps: number; isWarmup?: boolean }[],
  finish = true
) {
  const session = await startSessionForUser(prisma, userId, { sessionDate: date });
  const se = await addExerciseToSessionForUser(prisma, userId, session.id, exerciseId);
  for (const set of sets) {
    await logSetForUser(prisma, userId, {
      sessionExerciseId: se.id,
      weightKg: set.weightKg,
      reps: set.reps,
      isWarmup: set.isWarmup ?? false,
    });
  }
  if (finish) await finishSessionForUser(prisma, userId, session.id);
  return session;
}

describe("getRecentSessionSets", () => {
  it("returns the latest completed sessions newest first, skipping the current and unfinished ones", async () => {
    const { userId } = await createTestUser();
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Recent Session Exercise"),
      muscleGroup: "Back",
    });
    await seedSession(userId, exercise.id, "2026-02-20", [{ weightKg: 40, reps: 10 }]);
    await seedSession(userId, exercise.id, "2026-03-01", [{ weightKg: 50, reps: 10 }]);
    await seedSession(userId, exercise.id, "2026-03-08", [
      { weightKg: 30, reps: 10, isWarmup: true },
      { weightKg: 60, reps: 8 },
    ]);
    await seedSession(userId, exercise.id, "2026-03-10", [{ weightKg: 99, reps: 1 }], false);
    const current = await seedSession(userId, exercise.id, "2026-03-15", [{ weightKg: 70, reps: 5 }], false);

    const result = await getRecentSessionSets(prisma, userId, [exercise.id], current.id);
    expect(result[exercise.id]).toEqual([
      {
        sessionDate: "2026-03-08",
        sets: [
          { weight_kg: 30, reps: 10, is_warmup: true },
          { weight_kg: 60, reps: 8, is_warmup: false },
        ],
      },
      { sessionDate: "2026-03-01", sets: [{ weight_kg: 50, reps: 10, is_warmup: false }] },
    ]);
  });

  it("never returns another user's sets", async () => {
    const owner = await createTestUser();
    const other = await createTestUser();
    const presets = await prisma.exercises.findMany({ where: { is_preset: true }, select: { id: true }, take: 1 });
    const presetId = presets[0].id;
    const ownerSession = await seedSession(owner.userId, presetId, "2026-03-01", [{ weightKg: 80, reps: 5 }]);

    const result = await getRecentSessionSets(prisma, other.userId, [presetId], ownerSession.id);
    expect(result).toEqual({});
  });

  it("counts an exercise logged twice in one session as one session, merging its sets in order", async () => {
    const { userId } = await createTestUser();
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Twice Logged Exercise"),
      muscleGroup: "Chest",
    });
    const other = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Between Exercise"),
      muscleGroup: "Legs",
    });
    await seedSession(userId, exercise.id, "2026-04-01", [{ weightKg: 60, reps: 10 }]);
    await seedSession(userId, exercise.id, "2026-04-05", [{ weightKg: 70, reps: 8 }]);
    // Heavy entry, an unrelated exercise in between, then a back-off entry of the same exercise.
    const twice = await startSessionForUser(prisma, userId, { sessionDate: "2026-04-10" });
    const heavy = await addExerciseToSessionForUser(prisma, userId, twice.id, exercise.id);
    const between = await addExerciseToSessionForUser(prisma, userId, twice.id, other.id);
    const backOff = await addExerciseToSessionForUser(prisma, userId, twice.id, exercise.id);
    for (const [sessionExerciseId, weightKg, reps] of [
      [backOff.id, 60, 12],
      [heavy.id, 80, 5],
      [between.id, 100, 5],
      [heavy.id, 80, 4],
    ] as const) {
      await logSetForUser(prisma, userId, { sessionExerciseId, weightKg, reps, isWarmup: false });
    }
    await finishSessionForUser(prisma, userId, twice.id);

    const result = await getRecentSessionSets(prisma, userId, [exercise.id], crypto.randomUUID());
    expect(result[exercise.id]).toEqual([
      {
        sessionDate: "2026-04-10",
        sets: [
          { weight_kg: 80, reps: 5, is_warmup: false },
          { weight_kg: 80, reps: 4, is_warmup: false },
          { weight_kg: 60, reps: 12, is_warmup: false },
        ],
      },
      { sessionDate: "2026-04-05", sets: [{ weight_kg: 70, reps: 8, is_warmup: false }] },
    ]);
  });

  it("ranks each requested exercise's sessions independently", async () => {
    const { userId } = await createTestUser();
    const [a, b] = await Promise.all(
      ["Ranked A", "Ranked B"].map((label) =>
        createCustomExerciseForUser(prisma, userId, { name: uniqueExerciseName(label), muscleGroup: "Legs" })
      )
    );
    await seedSession(userId, a.id, "2026-05-01", [{ weightKg: 10, reps: 10 }]);
    await seedSession(userId, b.id, "2026-05-02", [{ weightKg: 20, reps: 10 }]);
    await seedSession(userId, a.id, "2026-05-03", [{ weightKg: 11, reps: 10 }]);
    await seedSession(userId, a.id, "2026-05-04", [{ weightKg: 12, reps: 10 }]);
    await seedSession(userId, a.id, "2026-05-05", [{ weightKg: 13, reps: 10 }]);

    const result = await getRecentSessionSets(prisma, userId, [a.id, b.id], crypto.randomUUID());
    expect(result[a.id].map((s) => s.sessionDate)).toEqual(["2026-05-05", "2026-05-04"]);
    expect(result[b.id]).toEqual([
      { sessionDate: "2026-05-02", sets: [{ weight_kg: 20, reps: 10, is_warmup: false }] },
    ]);
  });

  it("orders two sessions on the same day by completion time", async () => {
    const { userId } = await createTestUser();
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Same Day Exercise"),
      muscleGroup: "Back",
    });
    const morning = await seedSession(userId, exercise.id, "2026-06-01", [{ weightKg: 50, reps: 10 }]);
    const evening = await seedSession(userId, exercise.id, "2026-06-01", [{ weightKg: 55, reps: 8 }]);
    // Finish the session started first *last*, so creation order can't stand in for completion order.
    await prisma.sessions.update({ where: { id: evening.id }, data: { completed_at: new Date("2026-06-01T05:00:00Z") } });
    await prisma.sessions.update({ where: { id: morning.id }, data: { completed_at: new Date("2026-06-01T12:00:00Z") } });

    const result = await getRecentSessionSets(prisma, userId, [exercise.id], crypto.randomUUID());
    expect(result[exercise.id]).toEqual([
      { sessionDate: "2026-06-01", sets: [{ weight_kg: 50, reps: 10, is_warmup: false }] },
      { sessionDate: "2026-06-01", sets: [{ weight_kg: 55, reps: 8, is_warmup: false }] },
    ]);
  });
});

describe("updateSessionNotesForUser", () => {
  it("saves trimmed notes and clears them when blank", async () => {
    const { userId } = await createTestUser();
    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-03-01" });

    await updateSessionNotesForUser(prisma, userId, session.id, { notes: "  felt strong  " });
    let row = await prisma.sessions.findUnique({ where: { id: session.id }, select: { notes: true } });
    expect(row!.notes).toBe("felt strong");

    await updateSessionNotesForUser(prisma, userId, session.id, { notes: "   " });
    row = await prisma.sessions.findUnique({ where: { id: session.id }, select: { notes: true } });
    expect(row!.notes).toBeNull();
  });

  it("rejects updating another user's session", async () => {
    const owner = await createTestUser();
    const attacker = await createTestUser();
    const session = await startSessionForUser(prisma, owner.userId, { sessionDate: "2026-03-01" });

    await expect(
      updateSessionNotesForUser(prisma, attacker.userId, session.id, { notes: "hijacked" })
    ).rejects.toThrow();
    const row = await prisma.sessions.findUnique({ where: { id: session.id }, select: { notes: true } });
    expect(row!.notes).toBeNull();
  });
});

describe("getSessionPrs", () => {
  it("reports only exercises whose best working set beat every earlier session", async () => {
    const { userId } = await createTestUser();
    const improved = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Improved"),
      muscleGroup: "Legs",
    });
    await seedSession(userId, improved.id, "2026-04-01", [{ weightKg: 100, reps: 5 }]);

    const session = await startSessionForUser(prisma, userId, { sessionDate: "2026-04-08" });
    const se = await addExerciseToSessionForUser(prisma, userId, session.id, improved.id);
    await logSetForUser(prisma, userId, { sessionExerciseId: se.id, weightKg: 105, reps: 3, isWarmup: false });
    // A first-ever exercise has no record to beat, and a heavier warmup never counts.
    const firstTime = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("First Time"),
      muscleGroup: "Legs",
    });
    const se2 = await addExerciseToSessionForUser(prisma, userId, session.id, firstTime.id);
    await logSetForUser(prisma, userId, { sessionExerciseId: se2.id, weightKg: 40, reps: 8, isWarmup: false });
    const se3 = await addExerciseToSessionForUser(prisma, userId, session.id, improved.id);
    await logSetForUser(prisma, userId, { sessionExerciseId: se3.id, weightKg: 200, reps: 1, isWarmup: true });

    const prs = await getSessionPrs(prisma, userId, session.id);
    expect(prs).toEqual([
      { exerciseId: improved.id, exerciseName: improved.name, weightKg: 105, reps: 3 },
    ]);
  });

  it("counts more reps at the record weight as a PR", async () => {
    const { userId } = await createTestUser();
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Rep PR"),
      muscleGroup: "Arms",
    });
    await seedSession(userId, exercise.id, "2026-04-01", [{ weightKg: 30, reps: 10 }]);
    const later = await seedSession(userId, exercise.id, "2026-04-08", [
      { weightKg: 30, reps: 8 },
      { weightKg: 30, reps: 12 },
    ]);
    expect(await getSessionPrs(prisma, userId, later.id)).toEqual([
      { exerciseId: exercise.id, exerciseName: exercise.name, weightKg: 30, reps: 12 },
    ]);
  });

  it("returns nothing when no working set beat the previous best (a tie is not a PR)", async () => {
    const { userId } = await createTestUser();
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: uniqueExerciseName("Plateau"),
      muscleGroup: "Arms",
    });
    await seedSession(userId, exercise.id, "2026-04-01", [{ weightKg: 30, reps: 10 }]);
    const later = await seedSession(userId, exercise.id, "2026-04-08", [
      { weightKg: 30, reps: 10 },
      { weightKg: 25, reps: 15 },
    ]);
    expect(await getSessionPrs(prisma, userId, later.id)).toEqual([]);
  });

  it("returns nothing for another user's session", async () => {
    const owner = await createTestUser();
    const attacker = await createTestUser();
    const presets = await prisma.exercises.findMany({ where: { is_preset: true }, select: { id: true }, take: 1 });
    const session = await seedSession(owner.userId, presets[0].id, "2026-04-01", [{ weightKg: 60, reps: 5 }]);
    expect(await getSessionPrs(prisma, attacker.userId, session.id)).toEqual([]);
  });
});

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
