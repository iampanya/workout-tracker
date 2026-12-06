// Test-only: the pre-refactor (db, userId, raw) body API, parsing input the way the server actions
// do and delegating to the use cases with the Prisma adapter. DB tests seed and drive body scans
// through these. Never import from app code — actions and pages use lib/body/use-cases.ts with
// deps.body.

import type { PrismaClient } from "@prisma/client";
import { manualScanInputSchema } from "../manual";
import { BODY_ERRORS, BodyManualError } from "../model";
import { makeBodyDeps } from "../prisma-adapter";
import { bodyGoalsInputSchema, parseBodyImport, type BodyImportErrorCode } from "../schema";
import * as useCases from "../use-cases";

export type { BodyGoal, BodyManualErrorCode, BodyScan, BodySummary } from "../model";
export { BodyManualError } from "../model";

// A rejected import file (the action returns parseBodyImport's code instead of throwing).
export class BodyImportError extends Error {
  constructor(
    public readonly code: BodyImportErrorCode,
    message: string
  ) {
    super(message);
    this.name = "BodyImportError";
  }
}

export async function importBodyScansForUser(db: PrismaClient, userId: string, raw: unknown) {
  const parsed = parseBodyImport(raw);
  if (!parsed.ok) throw new BodyImportError(parsed.code, `Invalid body-scan import (${parsed.code})`);
  return useCases.importBodyScans(makeBodyDeps(db), userId, parsed.data);
}

export async function saveManualBodyScanForUser(db: PrismaClient, userId: string, raw: unknown, scanId?: string) {
  const parsed = manualScanInputSchema.safeParse(raw);
  if (!parsed.success) throw new BodyManualError("invalid", BODY_ERRORS.invalid);
  return useCases.saveManualBodyScan(makeBodyDeps(db), userId, parsed.data, scanId);
}

export async function listBodyScans(db: PrismaClient, userId: string) {
  return useCases.listBodyScans(makeBodyDeps(db), userId);
}

export async function getBodyScan(db: PrismaClient, userId: string, scanId: string) {
  return useCases.getBodyScan(makeBodyDeps(db), userId, scanId);
}

export async function deleteBodyScanForUser(db: PrismaClient, userId: string, scanId: string) {
  return useCases.deleteBodyScan(makeBodyDeps(db), userId, scanId);
}

export async function getLatestBodySummary(db: PrismaClient, userId: string) {
  return useCases.getLatestBodySummary(makeBodyDeps(db), userId);
}

export async function listBodyGoals(db: PrismaClient, userId: string) {
  return useCases.listBodyGoals(makeBodyDeps(db), userId);
}

export async function replaceBodyGoalsForUser(db: PrismaClient, userId: string, input: unknown) {
  return useCases.replaceBodyGoals(makeBodyDeps(db), userId, bodyGoalsInputSchema.parse(input));
}

export async function countWorkingSetsByMuscleGroup(db: PrismaClient, userId: string, fromDate: string, toDate: string) {
  return useCases.countWorkingSetsByMuscleGroup(makeBodyDeps(db), userId, fromDate, toDate);
}
