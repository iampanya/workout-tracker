// Body use cases: fn(deps, userId, cmd). Input is already validated by the caller (server
// actions parse with lib/body/schema.ts and manual.ts); these apply the rules and talk to the
// ports. Errors the UI translates are BodyManualError codes.

import { isUuid } from "@/lib/validation";
import { deriveManualMetrics, type ManualScanInput } from "./manual";
import {
  BODY_ERRORS,
  BodyManualError,
  balanceWindow,
  isFutureTime,
  type BodyGoal,
  type BodyScan,
  type BodySummary,
  type MuscleGroupSetCount,
} from "./model";
import type { BodyDeps } from "./ports";
import type { BodyGoalInput, BodyImportFile } from "./schema";

// Re-importing a scan (same measured_at) replaces it — that's how a misread value gets fixed.
export async function importBodyScans(
  deps: BodyDeps,
  userId: string,
  file: BodyImportFile
): Promise<{ imported: number; replaced: number }> {
  return deps.scans.upsertMany(userId, file.source, file.scans);
}

// Creates a manual scan, or replaces every value of one (with `scanId`). Only source "manual"
// rows can be edited — an imported scan is fixed by re-importing, so its segments/report stay.
// A time another of the user's scans already has is rejected rather than overwriting it.
export async function saveManualBodyScan(
  deps: BodyDeps,
  userId: string,
  cmd: ManualScanInput,
  scanId?: string
): Promise<string> {
  const measuredAt = new Date(cmd.measured_at);
  if (isFutureTime(measuredAt, deps.clock.now())) {
    throw new BodyManualError("futureTime", BODY_ERRORS.futureTime);
  }
  if (scanId !== undefined && !isUuid(scanId)) {
    throw new BodyManualError("notFound", BODY_ERRORS.notEditable);
  }
  const result = await deps.scans.saveManual(userId, measuredAt, deriveManualMetrics(cmd), scanId);
  if ("error" in result) {
    throw new BodyManualError(
      result.error,
      result.error === "duplicateTime" ? BODY_ERRORS.duplicateTime : BODY_ERRORS.notEditable
    );
  }
  return result.id;
}

export async function deleteBodyScan(deps: BodyDeps, userId: string, scanId: string): Promise<void> {
  if (!isUuid(scanId) || !(await deps.scans.delete(userId, scanId))) {
    throw new Error(BODY_ERRORS.scanNotFound);
  }
}

// Oldest first; the history list reverses it.
export async function listBodyScans(deps: BodyDeps, userId: string): Promise<BodyScan[]> {
  return deps.scans.list(userId);
}

// A malformed id is null (a 404), never a database error.
export async function getBodyScan(deps: BodyDeps, userId: string, scanId: string): Promise<BodyScan | null> {
  if (!isUuid(scanId)) return null;
  return deps.scans.find(userId, scanId);
}

export async function getLatestBodySummary(deps: BodyDeps, userId: string): Promise<BodySummary | null> {
  const [latest, previous] = await deps.scans.latestTwo(userId);
  if (!latest) return null;
  return { latest, previous: previous ?? null };
}

export async function listBodyGoals(deps: BodyDeps, userId: string): Promise<BodyGoal[]> {
  return deps.goals.list(userId);
}

// Replaces the user's whole goal set. A goal whose metric already exists keeps its start_value
// (only the target changes), so nudging a target doesn't reset progress; a new goal starts from
// the latest scan's value and fails if there's no scan with that value yet.
export async function replaceBodyGoals(deps: BodyDeps, userId: string, goals: BodyGoalInput[]): Promise<BodyGoal[]> {
  return deps.goals.replace(userId, goals);
}

export async function countWorkingSetsByMuscleGroup(
  deps: BodyDeps,
  userId: string,
  fromDate: string,
  toDate: string
): Promise<MuscleGroupSetCount[]> {
  return deps.volume.workingSetsByMuscleGroup(userId, fromDate, toDate);
}

export type BodyOverview = { scans: BodyScan[]; goals: BodyGoal[]; setCounts: MuscleGroupSetCount[] };

// Everything /body shows: scans (oldest first), goals, and the training of the balance window
// ending `today` (YYYY-MM-DD in TIME_ZONE). Independent reads, run in parallel.
export async function getBodyOverview(deps: BodyDeps, userId: string, today: string): Promise<BodyOverview> {
  const window = balanceWindow(today);
  const [scans, goals, setCounts] = await Promise.all([
    deps.scans.list(userId),
    deps.goals.list(userId),
    deps.volume.workingSetsByMuscleGroup(userId, window.from, window.to),
  ]);
  return { scans, goals, setCounts };
}
