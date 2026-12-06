import { describe, it, expect } from "vitest";
import { BACKUP_FORMAT, BACKUP_VERSION } from "@/lib/validation";
import { parseBackupFile, toBackupFile, type BackupData } from "./model";

const empty: BackupData = {
  exercises: [],
  routines: [],
  routine_exercises: [],
  sessions: [],
  session_exercises: [],
  sets: [],
};

describe("toBackupFile", () => {
  it("stamps the format, version and export time", () => {
    expect(toBackupFile(empty, new Date("2026-12-01T03:00:00Z"))).toEqual({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exported_at: "2026-12-01T03:00:00.000Z",
      data: empty,
    });
  });
});

describe("parseBackupFile", () => {
  it("accepts a file it exported", () => {
    const file = toBackupFile(empty, new Date());
    expect(parseBackupFile(JSON.parse(JSON.stringify(file)))).toEqual({ ok: true, data: file });
  });

  it("tags a file that isn't a backup as invalidFile", () => {
    expect(parseBackupFile({ format: "nope" })).toMatchObject({ ok: false, code: "invalidFile" });
    expect(parseBackupFile(null)).toMatchObject({ ok: false, code: "invalidFile" });
  });

  it("tags a backup from another version as unsupportedVersion", () => {
    const future = { ...toBackupFile(empty, new Date()), version: 99 };
    expect(parseBackupFile(future)).toMatchObject({
      ok: false,
      code: "unsupportedVersion",
      message: "Unsupported backup version",
    });
  });

  it("rejects a truncated file", () => {
    const { data, ...rest } = toBackupFile(empty, new Date());
    expect(parseBackupFile({ ...rest, data: { ...data, sets: undefined } })).toMatchObject({
      ok: false,
      code: "invalidFile",
    });
  });
});
