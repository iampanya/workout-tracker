import { describe, it, expect } from "vitest";
import { BACKUP_FORMAT, BACKUP_VERSION } from "@/lib/validation";
import { toBackupFile, type BackupData, type ImportMode, type ImportSummary } from "./model";
import type { BackupDeps } from "./ports";
import { exportBackup, importBackup } from "./use-cases";

const data: BackupData = {
  exercises: [],
  routines: [],
  routine_exercises: [],
  sessions: [],
  session_exercises: [],
  sets: [],
};
const summary: ImportSummary = { exercises: 1, routines: 0, routine_exercises: 0, sessions: 0, session_exercises: 0, sets: 0 };

// Stub store that records calls; the SQL (and isolation) is covered by prisma-adapter.test.ts.
function stub() {
  const calls: unknown[][] = [];
  const deps: BackupDeps = {
    backup: {
      async exportData(userId) {
        calls.push(["exportData", userId]);
        return data;
      },
      async importPayload(userId, file, mode) {
        calls.push(["importPayload", userId, file, mode]);
        return summary;
      },
    },
    clock: { now: () => new Date("2026-12-06T08:00:00Z") },
  };
  return { deps, calls };
}

describe("exportBackup", () => {
  it("wraps the caller's data in a file stamped with the clock's time", async () => {
    const { deps, calls } = stub();
    expect(await exportBackup(deps, "u1")).toEqual({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exported_at: "2026-12-06T08:00:00.000Z",
      data,
    });
    expect(calls).toEqual([["exportData", "u1"]]);
  });
});

describe("importBackup", () => {
  it.each<ImportMode>(["merge", "replace"])("passes the parsed file and %s mode to the store", async (mode) => {
    const { deps, calls } = stub();
    const file = toBackupFile(data, new Date());
    expect(await importBackup(deps, "u1", file, mode)).toEqual(summary);
    expect(calls).toEqual([["importPayload", "u1", file, mode]]);
  });
});
