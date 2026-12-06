// Body domain: scan/goal types and rules. Pure — no Prisma, no framework.
//
// The shapes mirror what the /body screens and the dashboard Body card already consume
// (snake_case column names, numbers instead of Decimals, the scan's day as YYYY-MM-DD).
// Import-file validation lives in schema.ts and the manual-entry form rules in manual.ts.

import { addDays } from "@/lib/date";
import {
  GOAL_METRICS,
  type BodyGoalInput,
  type BodyReport,
  type BodySegments,
  type GoalMetric,
  type ScanMetricKey,
} from "./schema";

export type BodyScan = {
  id: string;
  // ISO instant.
  measured_at: string;
  // YYYY-MM-DD in TIME_ZONE.
  scan_date: string;
  source: string;
  segments: BodySegments | null;
  report: BodyReport | null;
} & Record<ScanMetricKey, number | null>;

export type BodySummary = { latest: BodyScan; previous: BodyScan | null };

export type BodyGoal = { metric: GoalMetric; target: number; start_value: number };

// Working sets per muscle group over a window (the "where your sets go" side of the balance card).
export type MuscleGroupSetCount = { muscle_group: string | null; sets: number };

export const BODY_ERRORS = {
  scanNotFound: "Body scan not found or not owned by user",
  invalid: "Invalid manual body scan",
  futureTime: "Manual body scan is in the future",
  duplicateTime: "Another scan has this measured_at",
  notEditable: "Body scan not found or not editable",
  noBaseline: (metric: GoalMetric) => `No scan with ${metric} to start a goal from`,
} as const;

export type BodyManualErrorCode = "invalid" | "duplicateTime" | "futureTime" | "notFound";

// A rejected manual entry; `code` is translated by the UI (errors.body.*), `message` stays
// English for logs.
export class BodyManualError extends Error {
  constructor(
    public readonly code: BodyManualErrorCode,
    message: string
  ) {
    super(message);
    this.name = "BodyManualError";
  }
}

// A device clock a little ahead of the server's shouldn't block "now".
export const FUTURE_SLACK_MS = 5 * 60_000;

export function isFutureTime(measuredAt: Date, now: Date): boolean {
  return measuredAt.getTime() > now.getTime() + FUTURE_SLACK_MS;
}

// Goals come back in GOAL_METRICS order (weight, fat, muscle). Not created_at: goals saved in one
// transaction share its now(), so that order would be arbitrary.
export function sortGoals(goals: BodyGoal[]): BodyGoal[] {
  return [...goals].sort((a, b) => GOAL_METRICS.indexOf(a.metric) - GOAL_METRICS.indexOf(b.metric));
}

export type GoalReplacementPlan = {
  // Metrics the user already has a goal for: only the target changes, so progress isn't reset.
  retarget: { metric: GoalMetric; target: number }[];
  // New goals start from the latest scan's value.
  create: BodyGoal[];
};

// How replacing the user's goal set with `goals` writes. Goals not in the set are removed by the
// caller. Throws when a new goal has no value in the latest scan to start from.
export function planGoalReplacement(
  goals: BodyGoalInput[],
  existingMetrics: ReadonlySet<GoalMetric>,
  latest: Partial<Record<GoalMetric, number | null>> | null
): GoalReplacementPlan {
  const plan: GoalReplacementPlan = { retarget: [], create: [] };
  for (const goal of goals) {
    if (existingMetrics.has(goal.metric)) {
      plan.retarget.push({ metric: goal.metric, target: goal.target });
      continue;
    }
    const start = latest?.[goal.metric] ?? null;
    if (start === null) throw new Error(BODY_ERRORS.noBaseline(goal.metric));
    plan.create.push({ metric: goal.metric, target: goal.target, start_value: start });
  }
  return plan;
}

// The balance card compares the latest scan with this many days of training (today inclusive).
export const BALANCE_WINDOW_DAYS = 28;

export function balanceWindow(today: string): { from: string; to: string } {
  return { from: addDays(today, -(BALANCE_WINDOW_DAYS - 1)), to: today };
}
