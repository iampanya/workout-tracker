// What the insights use case reads. Query side only; the implementation MUST scope every query to
// the caller's userId (use-cases.db.test.ts proves it against the database).

import type { AnalysisSession, RoutineExerciseRef } from "./analysis";

export interface InsightsReadModel {
  // Completed sessions dated from..to (inclusive, YYYY-MM-DD), oldest first, with their working
  // sets; plus the current exercises of the routines those sessions used.
  window(
    userId: string,
    from: string,
    to: string
  ): Promise<{ sessions: AnalysisSession[]; routineExercises: RoutineExerciseRef[] }>;
}

export type InsightsDeps = { insights: InsightsReadModel };
