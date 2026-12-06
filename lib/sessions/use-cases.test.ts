import { randomUUID } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import { DEFAULT_REP_RANGE } from "@/lib/routines/rep-range";
import type { WeightStep } from "@/lib/insights/progression";
import { SESSION_ERRORS } from "./model";
import { makeFakeSessionDeps } from "./testing/fake";
import {
  addExercise,
  addExerciseWithContext,
  discardSession,
  finishSession,
  getLoggingView,
  getSessionPrs,
  logSet,
  removeExercise,
  startSession,
  updateNotes,
  updateSet,
} from "./use-cases";

function world() {
  const deps = makeFakeSessionDeps();
  const userId = randomUUID();
  const otherId = randomUUID();
  const bench = deps.addExercise({ userId: null, name: "Bench Press", muscleGroup: "Chest" });
  const squat = deps.addExercise({ userId: null, name: "Squat", muscleGroup: "Legs" });
  return { deps, userId, otherId, bench, squat };
}

async function freeform(w: ReturnType<typeof world>, sessionDate = "2026-01-05") {
  return startSession(w.deps, w.userId, { sessionDate });
}

async function withExercise(w: ReturnType<typeof world>, exerciseId = w.bench, sessionDate?: string) {
  const session = await freeform(w, sessionDate);
  const se = await addExercise(w.deps, w.userId, session.id, exerciseId);
  return { session, se };
}

const working = (sessionExerciseId: string, weightKg: number, reps: number) => ({
  sessionExerciseId,
  weightKg,
  reps,
  isWarmup: false,
});

describe("startSession", () => {
  it("starts a freeform session with no exercises", async () => {
    const w = world();
    const session = await startSession(w.deps, w.userId, { sessionDate: "2026-01-05", name: "Morning" });
    expect(session).toMatchObject({ user_id: w.userId, routine_id: null, name: "Morning" });
    expect(w.deps.state.sessionExercises).toEqual([]);
  });

  it("snapshots the routine's exercises in order", async () => {
    const w = world();
    const routineId = w.deps.addRoutine(w.userId, [w.squat, w.bench]);
    const session = await startSession(w.deps, w.userId, { sessionDate: "2026-01-05", routineId });
    expect(session.routine_id).toBe(routineId);
    expect(w.deps.state.sessionExercises.map((se) => [se.exercise_id, se.position])).toEqual([
      [w.squat, 0],
      [w.bench, 1],
    ]);
  });

  it("refuses another user's routine without creating a session", async () => {
    const w = world();
    const routineId = w.deps.addRoutine(w.otherId, [w.bench]);
    await expect(startSession(w.deps, w.userId, { sessionDate: "2026-01-05", routineId })).rejects.toThrow();
    expect(w.deps.state.sessions).toEqual([]);
  });
});

describe("addExercise", () => {
  it("appends at the next position, after a gap left by a removal", async () => {
    const w = world();
    const session = await freeform(w);
    await addExercise(w.deps, w.userId, session.id, w.bench);
    const middle = await addExercise(w.deps, w.userId, session.id, w.squat);
    await addExercise(w.deps, w.userId, session.id, w.bench);
    await removeExercise(w.deps, w.userId, middle.id);
    const added = await addExercise(w.deps, w.userId, session.id, w.squat);
    expect(added.position).toBe(3);
  });

  it("refuses another user's session", async () => {
    const w = world();
    const session = await freeform(w);
    await expect(addExercise(w.deps, w.otherId, session.id, w.bench)).rejects.toThrow(SESSION_ERRORS.sessionNotFound);
    expect(w.deps.state.sessionExercises).toEqual([]);
  });

  it("refuses an exercise the user can't see (another user's custom one)", async () => {
    const w = world();
    const session = await freeform(w);
    const theirs = w.deps.addExercise({ userId: w.otherId });
    await expect(addExercise(w.deps, w.userId, session.id, theirs)).rejects.toThrow(SESSION_ERRORS.exerciseNotVisible);
  });
});

describe("addExerciseWithContext", () => {
  it("returns the PR, recent sessions, and weight step alongside the new row", async () => {
    const w = world();
    const step: WeightStep = { kg: 5, source: "custom", autoKg: 2.5, autoSource: "default" };
    w.deps.state.weightSteps.set(w.userId, { [w.bench]: step });
    const past = await withExercise(w, w.bench, "2026-01-01");
    await logSet(w.deps, w.userId, working(past.se.id, 50, 10));
    await finishSession(w.deps, w.userId, past.session.id);

    const today = await freeform(w, "2026-01-07");
    const added = await addExerciseWithContext(w.deps, w.userId, today.id, w.bench);
    expect(added.session_id).toBe(today.id);
    expect(added.pr).toEqual({ weightKg: 50, reps: 10 });
    expect(added.lastSession).toEqual({ sessionDate: "2026-01-01", sets: [{ weight_kg: 50, reps: 10, is_warmup: false }] });
    expect(added.recentSessions).toHaveLength(1);
    expect(added.weightStep).toEqual(step);
  });

  it("returns no history for an exercise never done", async () => {
    const w = world();
    const session = await freeform(w);
    const added = await addExerciseWithContext(w.deps, w.userId, session.id, w.squat);
    expect(added).toMatchObject({ pr: null, lastSession: null, recentSessions: [], weightStep: null });
  });
});

describe("removeExercise", () => {
  it("refuses another user's session exercise", async () => {
    const w = world();
    const { se } = await withExercise(w);
    await expect(removeExercise(w.deps, w.otherId, se.id)).rejects.toThrow(SESSION_ERRORS.exerciseNotOwned);
    expect(w.deps.state.sessionExercises).toHaveLength(1);
  });
});

describe("logSet", () => {
  it("numbers sets from 1 and marks the first working set of an exercise a PR", async () => {
    const w = world();
    const { se } = await withExercise(w);
    const first = await logSet(w.deps, w.userId, working(se.id, 60, 8));
    expect(first.set).toMatchObject({ set_number: 1, weight_kg: 60, reps: 8, exercise_id: w.bench });
    expect(first.isPr).toBe(true);

    const lighter = await logSet(w.deps, w.userId, working(se.id, 55, 8));
    expect(lighter.set.set_number).toBe(2);
    expect(lighter.isPr).toBe(false);

    expect((await logSet(w.deps, w.userId, working(se.id, 60, 8))).isPr).toBe(false);
    expect((await logSet(w.deps, w.userId, working(se.id, 60, 9))).isPr).toBe(true);
  });

  it("skips the PR lookup for a warmup and never marks it a PR", async () => {
    const w = world();
    const { se } = await withExercise(w);
    const priorPr = vi.spyOn(w.deps.history, "priorPr");
    const warmup = await logSet(w.deps, w.userId, { ...working(se.id, 100, 5), isWarmup: true });
    expect(warmup.isPr).toBe(false);
    expect(priorPr).not.toHaveBeenCalled();
  });

  it("continues numbering after a middle set is deleted", async () => {
    const w = world();
    const { se } = await withExercise(w);
    await logSet(w.deps, w.userId, working(se.id, 60, 8));
    const middle = await logSet(w.deps, w.userId, working(se.id, 60, 8));
    await logSet(w.deps, w.userId, working(se.id, 60, 8));
    await w.deps.sets.delete(w.userId, middle.set.id);
    expect((await logSet(w.deps, w.userId, working(se.id, 60, 8))).set.set_number).toBe(4);
  });

  it("refuses another user's session exercise", async () => {
    const w = world();
    const { se } = await withExercise(w);
    await expect(logSet(w.deps, w.otherId, working(se.id, 60, 8))).rejects.toThrow(SESSION_ERRORS.sessionExerciseNotFound);
    expect(w.deps.state.sets).toEqual([]);
  });
});

describe("updateSet", () => {
  it("reads the prior record before writing, so an unchanged edit of the record set isn't a PR", async () => {
    const w = world();
    const { se } = await withExercise(w);
    const record = await logSet(w.deps, w.userId, working(se.id, 100, 5));
    const calls: string[] = [];
    const priorPr = w.deps.history.priorPr;
    const update = w.deps.sets.update;
    w.deps.history.priorPr = (...args) => (calls.push("priorPr"), priorPr(...args));
    w.deps.sets.update = (...args) => (calls.push("update"), update(...args));

    const result = await updateSet(w.deps, w.userId, record.set.id, { weightKg: 100, reps: 5, isWarmup: false });
    expect(calls).toEqual(["priorPr", "update"]);
    expect(result.isPr).toBe(false);
    expect((await updateSet(w.deps, w.userId, record.set.id, { weightKg: 105, reps: 5, isWarmup: false })).isPr).toBe(true);
  });

  it("refuses another user's set", async () => {
    const w = world();
    const { se } = await withExercise(w);
    const { set } = await logSet(w.deps, w.userId, working(se.id, 60, 8));
    await expect(updateSet(w.deps, w.otherId, set.id, { weightKg: 200, reps: 1, isWarmup: false })).rejects.toThrow(SESSION_ERRORS.setNotFound);
    expect(w.deps.state.sets[0].weight_kg).toBe(60);
  });
});

describe("finishSession", () => {
  it("stamps completed_at from the clock", async () => {
    const w = world();
    const { session, se } = await withExercise(w);
    await logSet(w.deps, w.userId, working(se.id, 60, 8));
    w.deps.state.now = new Date("2026-01-05T11:30:00Z");
    await finishSession(w.deps, w.userId, session.id);
    expect(w.deps.state.sessions[0].completed_at?.toISOString()).toBe("2026-01-05T11:30:00.000Z");
  });

  it("refuses a session without exercises, or with an exercise that has no sets", async () => {
    const w = world();
    const session = await freeform(w);
    await expect(finishSession(w.deps, w.userId, session.id)).rejects.toThrow(SESSION_ERRORS.finishWithoutExercises);
    await addExercise(w.deps, w.userId, session.id, w.bench);
    await expect(finishSession(w.deps, w.userId, session.id)).rejects.toThrow(SESSION_ERRORS.finishWithEmptyExercise);
    expect(w.deps.state.sessions[0].completed_at).toBeNull();
  });

  it("treats another user's session as having no exercises", async () => {
    const w = world();
    const { session, se } = await withExercise(w);
    await logSet(w.deps, w.userId, working(se.id, 60, 8));
    await expect(finishSession(w.deps, w.otherId, session.id)).rejects.toThrow(SESSION_ERRORS.finishWithoutExercises);
  });
});

describe("discardSession", () => {
  it("deletes the session with its exercises and sets, but not another user's", async () => {
    const w = world();
    const { session, se } = await withExercise(w);
    await logSet(w.deps, w.userId, working(se.id, 60, 8));
    await discardSession(w.deps, w.otherId, session.id);
    expect(w.deps.state.sessions).toHaveLength(1);
    await discardSession(w.deps, w.userId, session.id);
    expect(w.deps.state).toMatchObject({ sessions: [], sessionExercises: [], sets: [] });
  });
});

describe("updateNotes", () => {
  it("saves trimmed notes and clears blank ones", async () => {
    const w = world();
    const session = await freeform(w);
    await updateNotes(w.deps, w.userId, session.id, { notes: "  felt strong " });
    expect(w.deps.state.sessions[0].notes).toBe("felt strong");
    await updateNotes(w.deps, w.userId, session.id, { notes: "   " });
    expect(w.deps.state.sessions[0].notes).toBeNull();
  });

  it("refuses another user's session", async () => {
    const w = world();
    const session = await freeform(w);
    await expect(updateNotes(w.deps, w.otherId, session.id, { notes: "x" })).rejects.toThrow(SESSION_ERRORS.sessionNotFound);
  });
});

describe("getSessionPrs", () => {
  it("lists exercises whose best working set beat an earlier session", async () => {
    const w = world();
    const past = await withExercise(w, w.bench, "2026-01-01");
    await logSet(w.deps, w.userId, working(past.se.id, 60, 8));
    await finishSession(w.deps, w.userId, past.session.id);

    w.deps.state.now = new Date("2026-01-03T10:00:00Z");
    const today = await withExercise(w, w.bench, "2026-01-03");
    await logSet(w.deps, w.userId, working(today.se.id, 62.5, 8));
    expect(await getSessionPrs(w.deps, w.userId, today.session.id)).toEqual([
      { exerciseId: w.bench, exerciseName: "Bench Press", weightKg: 62.5, reps: 8 },
    ]);
    expect(await getSessionPrs(w.deps, w.otherId, today.session.id)).toEqual([]);
  });
});

describe("getLoggingView", () => {
  it("returns null for another user's session", async () => {
    const w = world();
    const session = await freeform(w);
    expect(await getLoggingView(w.deps, w.otherId, session.id)).toBeNull();
  });

  it("assembles the session header, exercises with sets, and routine targets", async () => {
    const w = world();
    const routineId = w.deps.addRoutine(w.userId, [w.bench], {
      [w.bench]: { targetSets: 4, repRange: { min: 5, max: 8 } },
    });
    const session = await startSession(w.deps, w.userId, { sessionDate: "2026-01-05", routineId, name: "Push" });
    const se = w.deps.state.sessionExercises[0];
    await logSet(w.deps, w.userId, working(se.id, 60, 8));
    const squat = await addExercise(w.deps, w.userId, session.id, w.squat);

    const view = await getLoggingView(w.deps, w.userId, session.id);
    expect(view!.session).toEqual({
      name: "Push",
      routineName: null,
      startedAt: session.started_at.toISOString(),
      notes: null,
    });
    expect(view!.exercises.map((e) => [e.sessionExerciseId, e.exerciseName])).toEqual([
      [se.id, "Bench Press"],
      [squat.id, "Squat"],
    ]);
    const [bench, legs] = view!.exercises;
    expect(bench.sets.map((s) => [s.set_number, s.weight_kg])).toEqual([[1, 60]]);
    expect(bench).toMatchObject({ targetSets: 4, repRange: { min: 5, max: 8 }, pr: { weightKg: 60, reps: 8 } });
    expect(legs).toMatchObject({ targetSets: null, repRange: DEFAULT_REP_RANGE, pr: null, target: null });
    expect(view!.availableExercises.map((e) => e.id).sort()).toEqual([w.bench, w.squat].sort());
  });
});
