// What the backup use cases need. The implementation MUST scope export and import to the caller's
// userId (no RLS) — prisma-adapter.test.ts proves it against the database.

import type { BackupData, BackupFile, ImportMode, ImportSummary } from "./model";

export interface BackupStore {
  // Everything the caller owns, in backup-file row shape (no user_id; presets excluded).
  exportData(userId: string): Promise<BackupData>;
  // Writes a parsed file into the caller's account in one transaction (all or nothing).
  importPayload(userId: string, file: BackupFile, mode: ImportMode): Promise<ImportSummary>;
}

export interface Clock {
  now(): Date;
}

export type BackupDeps = { backup: BackupStore; clock: Clock };
