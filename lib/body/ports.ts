// What the body use cases need from the outside world. Intent methods keep each action's query
// count what it was; multi-step writes are one method each so the implementation can make them
// atomic. Every method takes the caller's userId and the implementation MUST scope to it —
// per-user isolation lives in the adapter (no RLS), and repository.contract.ts proves it.

import type { ManualMetrics } from "./manual";
import type { BodyGoal, BodyScan, MuscleGroupSetCount } from "./model";
import type { BodyGoalInput, BodyScanInput } from "./schema";

export type ManualSaveResult = { id: string } | { error: "duplicateTime" | "notFound" };

export interface BodyScanRepository {
  // Oldest first (chart order).
  list(userId: string): Promise<BodyScan[]>;
  find(userId: string, scanId: string): Promise<BodyScan | null>;
  // The newest scan first, then the one before it (at most two).
  latestTwo(userId: string): Promise<BodyScan[]>;
  // Upserts every scan by (user_id, measured_at), atomically: a scan with an existing time is
  // fully replaced (fields it omits become null). `replaced` counts the times that existed.
  upsertMany(
    userId: string,
    source: string,
    scans: BodyScanInput[]
  ): Promise<{ imported: number; replaced: number }>;
  // Creates a "manual" scan, or (with scanId) replaces every value of the user's manual scan.
  // A time another of the user's scans has is `duplicateTime`; a scan that is missing, imported
  // or someone else's is `notFound`.
  saveManual(userId: string, measuredAt: Date, metrics: ManualMetrics, scanId?: string): Promise<ManualSaveResult>;
  // false when the scan doesn't exist or isn't the user's.
  delete(userId: string, scanId: string): Promise<boolean>;
}

export interface BodyGoalRepository {
  // In GOAL_METRICS order.
  list(userId: string): Promise<BodyGoal[]>;
  // Atomically replaces the user's goal set following planGoalReplacement (model.ts), against
  // the user's latest scan; throws (writing nothing) when a new goal has no baseline.
  replace(userId: string, goals: BodyGoalInput[]): Promise<BodyGoal[]>;
}

// Read model over the user's logged sets.
export interface TrainingVolume {
  // Working sets of completed sessions dated from..to (inclusive, YYYY-MM-DD), per muscle group.
  workingSetsByMuscleGroup(userId: string, from: string, to: string): Promise<MuscleGroupSetCount[]>;
}

export interface Clock {
  now(): Date;
}

export type BodyDeps = {
  scans: BodyScanRepository;
  goals: BodyGoalRepository;
  volume: TrainingVolume;
  clock: Clock;
};
