import "dotenv/config";
import { describe, it, expect, beforeAll } from "vitest";
import { createTestUser } from "@/lib/test-helpers";
import { prisma } from "@/lib/db";
import {
  listExercises,
  createCustomExerciseForUser,
  archiveExerciseForUser,
  listExerciseStats,
  listRecentExerciseIds,
  getVisibleExercise,
} from "./testing/db-fixtures";
import {
  startSessionForUser,
  addExerciseToSessionForUser,
  logSetForUser,
  finishSessionForUser,
} from "@/lib/sessions/testing/db-fixtures";

describe("exercises service", () => {
  let userId: string;
  let otherUserId: string;

  beforeAll(async () => {
    // Users are created directly in public.users via Prisma; the trigger provisions the profile.
    userId = (await createTestUser()).userId;
    otherUserId = (await createTestUser()).userId;
  });

  it("lists preset exercises for a fresh user", async () => {
    const exercises = await listExercises(prisma, userId);
    expect(exercises.some((e) => e.is_preset)).toBe(true);
  });

  it("creates a custom exercise owned by the user", async () => {
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: "Cable Fly",
      muscleGroup: "Chest",
    });
    expect(exercise.user_id).toBe(userId);
    expect(exercise.is_preset).toBe(false);
  });

  it("rejects an invalid exercise name", async () => {
    await expect(createCustomExerciseForUser(prisma, userId, { name: "" })).rejects.toThrow();
  });

  it("archives a custom exercise so it's excluded from the default list", async () => {
    const exercise = await createCustomExerciseForUser(prisma, userId, {
      name: "Temp Exercise",
      muscleGroup: "Legs",
    });
    await archiveExerciseForUser(prisma, userId, exercise.id);
    const exercises = await listExercises(prisma, userId);
    expect(exercises.find((e) => e.id === exercise.id)).toBeUndefined();
  });

  it("rejects a duplicate exercise name that differs only by case", async () => {
    await createCustomExerciseForUser(prisma, userId, { name: "Incline Press", muscleGroup: "Chest" });
    await expect(
      createCustomExerciseForUser(prisma, userId, { name: "incline press", muscleGroup: "Chest" })
    ).rejects.toThrow();
  });

  it("throws when archiving an exercise that doesn't exist or isn't owned by the user", async () => {
    await expect(
      archiveExerciseForUser(prisma, userId, "00000000-0000-0000-0000-000000000000")
    ).rejects.toThrow();
  });

  // Isolation: replaces the RLS guarantee now that queries run on a direct connection.
  it("does not leak or let a user mutate another user's exercise", async () => {
    const theirs = await createCustomExerciseForUser(prisma, otherUserId, {
      name: "Their Secret Lift",
      muscleGroup: "Back",
    });
    // A's list must not include B's custom exercise.
    const mine = await listExercises(prisma, userId);
    expect(mine.find((e) => e.id === theirs.id)).toBeUndefined();
    // A cannot archive B's exercise...
    await expect(archiveExerciseForUser(prisma, userId, theirs.id)).rejects.toThrow();
    // ...and it stays unarchived for B.
    const stillTheirs = await listExercises(prisma, otherUserId);
    expect(stillTheirs.find((e) => e.id === theirs.id)).toBeDefined();
  });
});

describe("getVisibleExercise", () => {
  it("returns presets and the user's own custom exercises, archived included", async () => {
    const { userId } = await createTestUser();
    const preset = await prisma.exercises.findFirstOrThrow({ where: { is_preset: true } });
    const mine = await createCustomExerciseForUser(prisma, userId, {
      name: `Visible Lift ${Date.now()}`,
      muscleGroup: "Legs",
    });
    await archiveExerciseForUser(prisma, userId, mine.id);

    expect(await getVisibleExercise(prisma, userId, preset.id)).toEqual({
      name: preset.name,
      muscle_group: preset.muscle_group,
    });
    expect(await getVisibleExercise(prisma, userId, mine.id)).toEqual({
      name: mine.name,
      muscle_group: "Legs",
    });
  });

  // Isolation: another user's custom exercise must not resolve (the page 404s).
  it("returns null for another user's custom exercise and for an unknown id", async () => {
    const { userId } = await createTestUser();
    const other = await createTestUser();
    const theirs = await createCustomExerciseForUser(prisma, other.userId, {
      name: `Hidden Lift ${Date.now()}`,
      muscleGroup: "Back",
    });

    expect(await getVisibleExercise(prisma, userId, theirs.id)).toBeNull();
    expect(await getVisibleExercise(prisma, userId, "00000000-0000-0000-0000-000000000000")).toBeNull();
  });
});

describe("listExerciseStats", () => {
  it("returns each logged exercise's PR and last completed date, scoped to the user", async () => {
    const { userId } = await createTestUser();
    const other = await createTestUser();
    const preset = await prisma.exercises.findFirstOrThrow({ where: { is_preset: true } });

    for (const [date, weightKg] of [["2026-06-01", 60], ["2026-06-08", 70]] as const) {
      const session = await startSessionForUser(prisma, userId, { sessionDate: date });
      const se = await addExerciseToSessionForUser(prisma, userId, session.id, preset.id);
      await logSetForUser(prisma, userId, { sessionExerciseId: se.id, weightKg, reps: 5, isWarmup: false });
      await finishSessionForUser(prisma, userId, session.id);
    }

    expect((await listExerciseStats(prisma, userId))[preset.id]).toEqual({
      pr: { weightKg: 70, reps: 5 },
      lastDate: "2026-06-08",
    });
    expect(await listExerciseStats(prisma, other.userId)).toEqual({});
  });
});

describe("listRecentExerciseIds", () => {
  it("returns completed-session exercises newest first, skipping archived, scoped to the user", async () => {
    const { userId } = await createTestUser();
    const other = await createTestUser();
    const [a, b, c] = await prisma.exercises.findMany({ where: { is_preset: true }, take: 3, orderBy: { name: "asc" } });
    const archived = await createCustomExerciseForUser(prisma, userId, { name: "Gone Lift", muscleGroup: "Core" });

    async function logSession(ownerId: string, date: string, exerciseIds: string[], finish = true) {
      const session = await startSessionForUser(prisma, ownerId, { sessionDate: date });
      for (const exerciseId of exerciseIds) {
        const se = await addExerciseToSessionForUser(prisma, ownerId, session.id, exerciseId);
        await logSetForUser(prisma, ownerId, { sessionExerciseId: se.id, weightKg: 20, reps: 5, isWarmup: false });
      }
      if (finish) await finishSessionForUser(prisma, ownerId, session.id);
    }

    await logSession(userId, "2026-06-01", [a.id, archived.id]);
    await logSession(userId, "2026-06-08", [b.id]);
    await logSession(userId, "2026-06-15", [c.id], false); // in progress → not "recent"
    await archiveExerciseForUser(prisma, userId, archived.id);
    await logSession(other.userId, "2026-06-20", [c.id]);

    expect(await listRecentExerciseIds(prisma, userId)).toEqual([b.id, a.id]);
    expect(await listRecentExerciseIds(prisma, userId, 1)).toEqual([b.id]);
    // Isolation: the other user's history never shows up, and theirs has only their own.
    expect(await listRecentExerciseIds(prisma, other.userId)).toEqual([c.id]);
  });
});
