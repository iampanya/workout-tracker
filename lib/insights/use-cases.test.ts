import { describe, it, expect } from "vitest";
import { WINDOW_WEEKS, buildInsights, type AnalysisSession, type RoutineExerciseRef } from "./analysis";
import type { InsightsReadModel } from "./ports";
import { getInsights } from "./use-cases";

const userId = "user-1";
const today = "2026-11-25"; // Wednesday

const sessions: AnalysisSession[] = [
  {
    id: "s1",
    date: "2026-11-24",
    routineId: "r1",
    exercises: [{ exerciseId: "e1", name: "Bench", muscleGroup: "Chest", sets: [{ weightKg: 80, reps: 8 }] }],
  },
];
const routineExercises: RoutineExerciseRef[] = [
  { routineId: "r1", routineName: "Push", exerciseId: "e1", exerciseName: "Bench" },
];

describe("getInsights", () => {
  it(`reads the ${WINDOW_WEEKS}-week window ending today and analyses it`, async () => {
    const windows: unknown[][] = [];
    const insights: InsightsReadModel = {
      async window(...args) {
        windows.push(args);
        return { sessions, routineExercises };
      },
    };
    const result = await getInsights({ insights }, userId, today);
    // The window starts on the Monday WINDOW_WEEKS - 1 weeks before this week's.
    expect(windows).toEqual([[userId, "2026-10-05", today]]);
    expect(result).toEqual(buildInsights(sessions, routineExercises, today));
  });
});
