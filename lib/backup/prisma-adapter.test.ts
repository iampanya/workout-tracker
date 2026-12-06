import "dotenv/config";
import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { createTestUser } from "@/lib/test-helpers";
import { toBackupFile } from "./model";
import { makeBackupStore } from "./prisma-adapter";

const store = makeBackupStore(prisma);

async function seed(userId: string) {
  const exercise = await prisma.exercises.create({
    data: { user_id: userId, name: `Iso Row ${randomUUID().slice(0, 8)}`, muscle_group: "Back", is_preset: false },
  });
  const session = await prisma.sessions.create({
    data: { user_id: userId, session_date: new Date("2026-07-01"), completed_at: new Date() },
  });
  const se = await prisma.session_exercises.create({
    data: { user_id: userId, session_id: session.id, exercise_id: exercise.id, position: 0 },
  });
  await prisma.sets.create({
    data: { user_id: userId, session_exercise_id: se.id, exercise_id: exercise.id, set_number: 1, weight_kg: 60, reps: 8 },
  });
}

const counts = async (userId: string) => {
  const data = await store.exportData(userId);
  return Object.fromEntries(Object.entries(data).map(([table, rows]) => [table, rows.length]));
};

// Per-user isolation (no RLS): export reads only the caller's rows, and an import — even a
// replace, which wipes first — only ever touches the caller's account.
describe("backup store isolation", () => {
  it("exports nothing of another user's", async () => {
    const owner = (await createTestUser()).userId;
    const intruder = (await createTestUser()).userId;
    await seed(owner);
    expect(await counts(owner)).toMatchObject({ exercises: 1, sessions: 1, session_exercises: 1, sets: 1 });
    expect(Object.values(await counts(intruder)).every((n) => n === 0)).toBe(true);
  });

  it("a replace import into one account leaves another account intact", async () => {
    const owner = (await createTestUser()).userId;
    const other = (await createTestUser()).userId;
    await seed(owner);
    await seed(other);
    const ownerBefore = await store.exportData(owner);

    const empty = toBackupFile(
      { exercises: [], routines: [], routine_exercises: [], sessions: [], session_exercises: [], sets: [] },
      new Date()
    );
    await store.importPayload(other, empty, "replace");

    expect(Object.values(await counts(other)).every((n) => n === 0)).toBe(true);
    expect(await store.exportData(owner)).toEqual(ownerBefore);
  });
});
