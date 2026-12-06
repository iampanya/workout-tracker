// Insights use case: loads the analysis window and runs the pure rules in ./analysis.

import { buildInsights, windowWeeks, type Insights } from "./analysis";
import type { InsightsDeps } from "./ports";

// Everything the /insights page and the dashboard card show. `today` is YYYY-MM-DD in TIME_ZONE.
export async function getInsights(deps: InsightsDeps, userId: string, today: string): Promise<Insights> {
  const { sessions, routineExercises } = await deps.insights.window(userId, windowWeeks(today)[0], today);
  return buildInsights(sessions, routineExercises, today);
}
