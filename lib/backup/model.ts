// Backup domain: the JSON backup file and the rules for reading one. Pure — the file schema is
// backupFileSchema (lib/validation.ts); the import itself is the atomic SQL function
// import_backup, reached through the BackupStore port.

import { BACKUP_FORMAT, BACKUP_VERSION, backupFileSchema, type BackupFile } from "@/lib/validation";

export type { BackupFile };
export type BackupData = BackupFile["data"];

export type ImportMode = "merge" | "replace";

// Per-table count of rows actually written by an import (skipped rows aren't counted).
export type ImportSummary = {
  exercises: number;
  routines: number;
  routine_exercises: number;
  sessions: number;
  session_exercises: number;
  sets: number;
};

// What the UI translates (errors.backup.*) when a file is rejected.
export type BackupImportErrorCode = "invalidFile" | "unsupportedVersion";

export type ParsedBackup =
  | { ok: true; data: BackupFile }
  | { ok: false; code: BackupImportErrorCode; message: string };

// Validates a raw file before it reaches the database. A wrong version is its own code so the
// UI can say the file is from a newer app; `message` stays English for logs.
export function parseBackupFile(raw: unknown): ParsedBackup {
  const parsed = backupFileSchema.safeParse(raw);
  if (parsed.success) return { ok: true, data: parsed.data };
  const issue = parsed.error.issues[0];
  return {
    ok: false,
    code: issue?.path[0] === "version" ? "unsupportedVersion" : "invalidFile",
    message: issue?.message ?? "Invalid backup file",
  };
}

// The file the Export button downloads. user_id is never in it (import stamps the caller's id).
export function toBackupFile(data: BackupData, exportedAt: Date): BackupFile {
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exported_at: exportedAt.toISOString(), data };
}
