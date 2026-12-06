import "dotenv/config";
import { describe, it, expect, beforeAll } from "vitest";
import { createTestUser } from "@/lib/test-helpers";
import { prisma } from "@/lib/db";
import { createCustomExerciseForUser } from "@/lib/exercises/testing/db-fixtures";
import {
  addExerciseToSessionForUser,
  finishSessionForUser,
  logSetForUser,
  startSessionForUser,
} from "@/lib/sessions/testing/db-fixtures";
import { makeDashboardReadModel } from "./prisma-adapter";

const readModel = makeDashboardReadModel(prisma);

// Per-user isolation (no RLS): every method must ignore another user's training, even when
// handed the owner's session ids.
describe("dashboard read model isolation", () => {
  let owner: string;
  let intruder: string;
  let sessionId: string;

  beforeAll(async () => {
    owner = (await createTestUser()).userId;
    intruder = (await createTestUser()).userId;
    const exercise = await createCustomExerciseForUser(prisma, owner, {
      name: `Isolation Lift ${Date.now()}`,
      muscleGroup: "Back",
    });
    // A lighter earlier session (before the queried range) so the later one sets a PR.
    const seed = async (date: string, weightKg: number) => {
      const session = await startSessionForUser(prisma, owner, { sessionDate: date });
      const se = await addExerciseToSessionForUser(prisma, owner, session.id, exercise.id);
      await logSetForUser(prisma, owner, { sessionExerciseId: se.id, weightKg, reps: 5, isWarmup: false });
      await finishSessionForUser(prisma, owner, session.id);
      return session.id;
    };
    await seed("2026-02-20", 90);
    sessionId = await seed("2026-03-04", 100);
  });

  it("the owner sees their own training", async () => {
    expect(await readModel.completedSessionDays(owner, "2026-03-01", "2026-03-31")).toEqual([
      { id: sessionId, date: "2026-03-04" },
    ]);
    expect(await readModel.workingVolumeKg(owner, [sessionId])).toBe(500);
    expect(await readModel.topPrs(owner, 6)).toEqual([expect.objectContaining({ weightKg: 100, reps: 5 })]);
    expect(await readModel.lastCompletedSessionId(owner)).toBe(sessionId);
    expect(await readModel.sessionPrs(owner, sessionId)).toHaveLength(1);
  });

  it("another user sees none of it", async () => {
    expect(await readModel.completedSessionDays(intruder, "2026-03-01", "2026-03-31")).toEqual([]);
    expect(await readModel.workingVolumeKg(intruder, [sessionId])).toBe(0);
    expect(await readModel.topPrs(intruder, 6)).toEqual([]);
    expect(await readModel.lastCompletedSessionId(intruder)).toBeNull();
    expect(await readModel.sessionPrs(intruder, sessionId)).toEqual([]);
  });
});
