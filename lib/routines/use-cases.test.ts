import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { ROUTINE_ERRORS } from "./model";
import { makeFakeRoutineDeps } from "./testing/fake";
import {
  addExercise,
  createRoutine,
  deleteRoutine,
  getRoutineEditorView,
  getRoutineExercises,
  getRoutineTargets,
  listRoutines,
  moveExercise,
  removeExercise,
  updateRepRange,
  updateTargetSets,
} from "./use-cases";

function setup() {
  const deps = makeFakeRoutineDeps();
  const owner = randomUUID();
  const intruder = randomUUID();
  const bench = deps.addExercise({ userId: null, name: "Bench Press" });
  const squat = deps.addExercise({ userId: null, name: "Squat" });
  const row = deps.addExercise({ userId: null, name: "Row" });
  return { deps, owner, intruder, bench, squat, row };
}

async function routineOf(ctx: ReturnType<typeof setup>, exerciseIds: string[]) {
  const routine = await createRoutine(ctx.deps, ctx.owner, { name: "Full Body" });
  const entries = [];
  for (const exerciseId of exerciseIds) {
    entries.push(await addExercise(ctx.deps, ctx.owner, { routineId: routine.id, exerciseId }));
  }
  return { routine, entries };
}

const order = async (ctx: ReturnType<typeof setup>, routineId: string) =>
  (await getRoutineExercises(ctx.deps, ctx.owner, routineId)).exercises.map((e) => e.exercise.name);

describe("createRoutine / listRoutines / deleteRoutine", () => {
  it("creates a routine with no notes unless given, and lists it with a preview", async () => {
    const ctx = setup();
    const { routine } = await routineOf(ctx, [ctx.bench, ctx.squat]);
    expect(routine.notes).toBeNull();
    const [item] = await listRoutines(ctx.deps, ctx.owner);
    expect(item).toMatchObject({ id: routine.id, exerciseCount: 2, exerciseNames: ["Bench Press", "Squat"] });
  });

  it("deletes the caller's routine and ignores anyone else's", async () => {
    const ctx = setup();
    const { routine } = await routineOf(ctx, [ctx.bench]);
    await deleteRoutine(ctx.deps, ctx.intruder, routine.id);
    expect(await listRoutines(ctx.deps, ctx.owner)).toHaveLength(1);
    await deleteRoutine(ctx.deps, ctx.owner, routine.id);
    expect(await listRoutines(ctx.deps, ctx.owner)).toEqual([]);
    expect(ctx.deps.state.entries).toEqual([]);
  });
});

describe("addExercise", () => {
  it("appends at max(position) + 1, past the gap a removed exercise leaves", async () => {
    const ctx = setup();
    const { routine, entries } = await routineOf(ctx, [ctx.bench, ctx.squat, ctx.row]);
    expect(entries.map((e) => e.position)).toEqual([0, 1, 2]);
    await removeExercise(ctx.deps, ctx.owner, entries[1].id);
    const added = await addExercise(ctx.deps, ctx.owner, { routineId: routine.id, exerciseId: ctx.squat, targetSets: 3 });
    expect(added).toMatchObject({ position: 3, target_sets: 3, user_id: ctx.owner });
  });

  it("rejects another user's routine and adds nothing", async () => {
    const ctx = setup();
    const { routine } = await routineOf(ctx, []);
    await expect(
      addExercise(ctx.deps, ctx.intruder, { routineId: routine.id, exerciseId: ctx.bench })
    ).rejects.toThrow(ROUTINE_ERRORS.routineNotFound);
    expect(ctx.deps.state.entries).toEqual([]);
  });

  it("rejects an exercise the caller can't see (another user's custom one)", async () => {
    const ctx = setup();
    const { routine } = await routineOf(ctx, []);
    const theirs = ctx.deps.addExercise({ userId: ctx.intruder, name: "Secret" });
    await expect(
      addExercise(ctx.deps, ctx.owner, { routineId: routine.id, exerciseId: theirs })
    ).rejects.toThrow(ROUTINE_ERRORS.exerciseNotVisible);
    await expect(
      addExercise(ctx.deps, ctx.owner, { routineId: routine.id, exerciseId: randomUUID() })
    ).rejects.toThrow(ROUTINE_ERRORS.exerciseNotVisible);
  });
});

describe("moveExercise", () => {
  it("swaps with the neighbor in order", async () => {
    const ctx = setup();
    const { routine, entries } = await routineOf(ctx, [ctx.bench, ctx.squat, ctx.row]);
    await moveExercise(ctx.deps, ctx.owner, entries[1].id, "up");
    expect(await order(ctx, routine.id)).toEqual(["Squat", "Bench Press", "Row"]);
    await moveExercise(ctx.deps, ctx.owner, entries[1].id, "down");
    expect(await order(ctx, routine.id)).toEqual(["Bench Press", "Squat", "Row"]);
  });

  it("moves across the gap a removed exercise leaves", async () => {
    const ctx = setup();
    const { routine, entries } = await routineOf(ctx, [ctx.bench, ctx.squat, ctx.row]);
    await removeExercise(ctx.deps, ctx.owner, entries[1].id);
    await moveExercise(ctx.deps, ctx.owner, entries[2].id, "up");
    expect(await order(ctx, routine.id)).toEqual(["Row", "Bench Press"]);
  });

  it("does nothing at either end", async () => {
    const ctx = setup();
    const { routine, entries } = await routineOf(ctx, [ctx.bench, ctx.squat]);
    await moveExercise(ctx.deps, ctx.owner, entries[0].id, "up");
    await moveExercise(ctx.deps, ctx.owner, entries[1].id, "down");
    expect(await order(ctx, routine.id)).toEqual(["Bench Press", "Squat"]);
  });

  it("rejects another user's entry and leaves the order alone", async () => {
    const ctx = setup();
    const { routine, entries } = await routineOf(ctx, [ctx.bench, ctx.squat]);
    await expect(moveExercise(ctx.deps, ctx.intruder, entries[1].id, "up")).rejects.toThrow(
      ROUTINE_ERRORS.routineExerciseNotFound
    );
    expect(await order(ctx, routine.id)).toEqual(["Bench Press", "Squat"]);
  });
});

describe("targets", () => {
  it("sets target sets and a rep range, exposed by exercise id", async () => {
    const ctx = setup();
    const { routine, entries } = await routineOf(ctx, [ctx.bench]);
    await updateTargetSets(ctx.deps, ctx.owner, entries[0].id, { targetSets: 4 });
    await updateRepRange(ctx.deps, ctx.owner, entries[0].id, { repRange: { min: 5, max: 8 } });
    expect(await getRoutineTargets(ctx.deps, ctx.owner, routine.id)).toEqual({
      [ctx.bench]: { targetSets: 4, repRange: { min: 5, max: 8 } },
    });
  });

  it("rejects changing another user's entry", async () => {
    const ctx = setup();
    const { entries } = await routineOf(ctx, [ctx.bench]);
    await expect(
      updateTargetSets(ctx.deps, ctx.intruder, entries[0].id, { targetSets: 9 })
    ).rejects.toThrow(ROUTINE_ERRORS.routineExerciseNotFound);
    await expect(
      updateRepRange(ctx.deps, ctx.intruder, entries[0].id, { repRange: null })
    ).rejects.toThrow(ROUTINE_ERRORS.routineExerciseNotFound);
    expect(ctx.deps.state.entries[0].target_sets).toBeNull();
  });
});

describe("reading a routine", () => {
  it("getRoutineExercises throws for a routine that isn't the caller's", async () => {
    const ctx = setup();
    const { routine } = await routineOf(ctx, [ctx.bench]);
    await expect(getRoutineExercises(ctx.deps, ctx.intruder, routine.id)).rejects.toThrow(
      ROUTINE_ERRORS.routineNotFound
    );
  });

  it("getRoutineEditorView returns the routine, catalog and recent ids, or null for anyone else", async () => {
    const ctx = setup();
    const { routine } = await routineOf(ctx, [ctx.squat]);
    ctx.deps.state.recentExerciseIds.set(ctx.owner, [ctx.squat]);
    const view = await getRoutineEditorView(ctx.deps, ctx.owner, routine.id);
    expect(view?.routine.id).toBe(routine.id);
    expect(view?.exercises.map((e) => e.exercise.id)).toEqual([ctx.squat]);
    expect(view?.availableExercises.map((e) => e.name).sort()).toEqual(["Bench Press", "Row", "Squat"]);
    expect(view?.recentExerciseIds).toEqual([ctx.squat]);
    expect(await getRoutineEditorView(ctx.deps, ctx.intruder, routine.id)).toBeNull();
  });
});
