// Test-only: the `(db, userId, input)` routine API over the use cases (zod parse included), used by
// DB tests — this domain's and others' (insights, sessions) — to seed routines. Never app code:
// the app parses in lib/actions/routines.ts and gets its deps from lib/composition.
import type { PrismaClient } from "@prisma/client";
import {
  createRoutineSchema,
  addRoutineExerciseSchema,
  updateRoutineTargetSetsSchema,
  updateRoutineRepRangeSchema,
} from "@/lib/validation";
import { makeRoutineDeps } from "../prisma-adapter";
import * as uc from "../use-cases";
import type { Routine, RoutineExercise, RoutineExerciseWithExercise, RoutineListItem, RoutineTarget } from "../model";

export type { Routine, RoutineExercise, RoutineExerciseWithExercise, RoutineListItem, RoutineTarget };

export async function listRoutines(db: PrismaClient, userId: string): Promise<RoutineListItem[]> {
  return uc.listRoutines(makeRoutineDeps(db), userId);
}

export async function createRoutineForUser(db: PrismaClient, userId: string, input: unknown): Promise<Routine> {
  return uc.createRoutine(makeRoutineDeps(db), userId, createRoutineSchema.parse(input));
}

export async function deleteRoutineForUser(db: PrismaClient, userId: string, routineId: string): Promise<void> {
  return uc.deleteRoutine(makeRoutineDeps(db), userId, routineId);
}

export async function getRoutineWithExercises(db: PrismaClient, userId: string, routineId: string) {
  return uc.getRoutineExercises(makeRoutineDeps(db), userId, routineId);
}

export async function addExerciseToRoutineForUser(
  db: PrismaClient,
  userId: string,
  input: unknown
): Promise<RoutineExercise> {
  const cmd = addRoutineExerciseSchema.omit({ position: true }).parse(input);
  return uc.addExercise(makeRoutineDeps(db), userId, cmd);
}

export async function removeRoutineExerciseForUser(db: PrismaClient, userId: string, id: string): Promise<void> {
  return uc.removeExercise(makeRoutineDeps(db), userId, id);
}

export async function moveRoutineExerciseForUser(
  db: PrismaClient,
  userId: string,
  id: string,
  direction: "up" | "down"
): Promise<void> {
  return uc.moveExercise(makeRoutineDeps(db), userId, id, direction);
}

export async function updateRoutineExerciseTargetSetsForUser(
  db: PrismaClient,
  userId: string,
  id: string,
  input: unknown
): Promise<void> {
  return uc.updateTargetSets(makeRoutineDeps(db), userId, id, updateRoutineTargetSetsSchema.parse(input));
}

export async function updateRoutineExerciseRepRangeForUser(
  db: PrismaClient,
  userId: string,
  id: string,
  input: unknown
): Promise<void> {
  return uc.updateRepRange(makeRoutineDeps(db), userId, id, updateRoutineRepRangeSchema.parse(input));
}

export async function getRoutineTargets(
  db: PrismaClient,
  userId: string,
  routineId: string
): Promise<Record<string, RoutineTarget>> {
  return uc.getRoutineTargets(makeRoutineDeps(db), userId, routineId);
}
