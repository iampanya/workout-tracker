import { describe, it, expect } from "vitest";
import { defaultWeightStep, nextTarget, type WeightStep } from "@/lib/insights/progression";
import { DEFAULT_REP_RANGE } from "@/lib/routines/rep-range";
import type { LastSession } from "./last-session";
import { buildLoggingExercises } from "./logging-view";

type Row = { id: string; set_number: number; weight_kg: unknown; reps: number; is_warmup: boolean };

const set = (id: string, set_number: number, weight_kg: unknown, reps = 8): Row => ({
  id,
  set_number,
  weight_kg,
  reps,
  is_warmup: false,
});

function sessionExercise(sets: Row[], muscle_group: string | null = "Chest") {
  return { id: "se-1", exercise_id: "ex-1", exercises: { name: "Bench Press", muscle_group }, sets };
}

const empty = { priorPrs: {}, recentSessions: {}, routineTargets: {}, weightSteps: {} };

const recent: LastSession[] = [
  { sessionDate: "2026-01-08", sets: [{ weight_kg: 60, reps: 12, is_warmup: false }] },
  { sessionDate: "2026-01-05", sets: [{ weight_kg: 60, reps: 10, is_warmup: false }] },
];

describe("buildLoggingExercises", () => {
  it("orders sets by set_number and coerces Decimal-like weights to numbers", () => {
    const [exercise] = buildLoggingExercises({
      ...empty,
      sessionExercises: [sessionExercise([set("b", 3, "62.5"), set("a", 1, 60)])],
    });
    expect(exercise.sets.map((s) => [s.id, s.weight_kg])).toEqual([
      ["a", 60],
      ["b", 62.5],
    ]);
    expect(typeof exercise.sets[1].weight_kg).toBe("number");
  });

  it("keeps the other set fields as they are", () => {
    const [exercise] = buildLoggingExercises({
      ...empty,
      sessionExercises: [sessionExercise([set("a", 1, 60, 5)])],
    });
    expect(exercise.sets[0]).toEqual({ id: "a", set_number: 1, weight_kg: 60, reps: 5, is_warmup: false });
  });

  it("falls back to the default rep range, no target sets, and the muscle-group step", () => {
    const [exercise] = buildLoggingExercises({ ...empty, sessionExercises: [sessionExercise([], "Legs")] });
    expect(exercise.repRange).toEqual(DEFAULT_REP_RANGE);
    expect(exercise.targetSets).toBeNull();
    expect(exercise.weightStep).toEqual(defaultWeightStep("Legs"));
  });

  it("uses the routine's rep range and target sets when the session came from a routine", () => {
    const [exercise] = buildLoggingExercises({
      ...empty,
      sessionExercises: [sessionExercise([])],
      routineTargets: { "ex-1": { targetSets: 4, repRange: { min: 5, max: 8 } } },
    });
    expect(exercise.repRange).toEqual({ min: 5, max: 8 });
    expect(exercise.targetSets).toBe(4);
  });

  it("uses DEFAULT_REP_RANGE when the routine sets target sets but no rep range", () => {
    const [exercise] = buildLoggingExercises({
      ...empty,
      sessionExercises: [sessionExercise([])],
      routineTargets: { "ex-1": { targetSets: 3, repRange: null } },
    });
    expect(exercise.repRange).toEqual(DEFAULT_REP_RANGE);
    expect(exercise.targetSets).toBe(3);
  });

  it("computes the target from recent sessions, the rep range, and the exercise's weight step", () => {
    const step: WeightStep = { kg: 5, source: "custom", autoKg: 2.5, autoSource: "default" };
    const [exercise] = buildLoggingExercises({
      ...empty,
      sessionExercises: [sessionExercise([])],
      recentSessions: { "ex-1": recent },
      weightSteps: { "ex-1": step },
      priorPrs: { "ex-1": { weightKg: 60, reps: 12 } },
    });
    expect(exercise.weightStep).toEqual(step);
    expect(exercise.target).toEqual(nextTarget(recent, DEFAULT_REP_RANGE, 5));
    expect(exercise.target).not.toBeNull();
    expect(exercise.lastSession).toEqual(recent[0]);
    expect(exercise.recentSessions).toEqual(recent);
    expect(exercise.pr).toEqual({ weightKg: 60, reps: 12 });
  });

  it("has no last session, target, or PR for an exercise without history", () => {
    const [exercise] = buildLoggingExercises({ ...empty, sessionExercises: [sessionExercise([])] });
    expect(exercise.lastSession).toBeNull();
    expect(exercise.recentSessions).toEqual([]);
    expect(exercise.target).toBeNull();
    expect(exercise.pr).toBeNull();
  });

  it("keeps the session's exercise order and identifiers", () => {
    const exercises = buildLoggingExercises({
      ...empty,
      sessionExercises: [
        { id: "se-2", exercise_id: "ex-2", exercises: { name: "Squat", muscle_group: "Legs" }, sets: [] },
        sessionExercise([]),
      ],
    });
    expect(exercises.map((e) => [e.sessionExerciseId, e.exerciseId, e.exerciseName])).toEqual([
      ["se-2", "ex-2", "Squat"],
      ["se-1", "ex-1", "Bench Press"],
    ]);
  });
});
