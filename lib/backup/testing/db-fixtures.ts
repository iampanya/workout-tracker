// Test-only: the pre-phase-7 service API (prisma first, raw file in) that the backup DB tests drive.
// App code parses in the action (parseBackupFile) and calls the use cases with deps.backup.

import type { PrismaClient } from "@prisma/client";
import type { BackupFile } from "@/lib/validation";
import { parseBackupFile, type BackupImportErrorCode, type ImportMode, type ImportSummary } from "../model";
import { makeBackupDeps } from "../prisma-adapter";
import { exportBackup, importBackup } from "../use-cases";

export type { BackupImportErrorCode, ImportMode, ImportSummary };

export async function exportUserData(db: PrismaClient, userId: string): Promise<BackupFile> {
  return exportBackup(makeBackupDeps(db), userId);
}

// A rejected backup file. `code` is what the UI translates (errors.backup.*); `message` stays
// English for logs.
export class BackupImportError extends Error {
  constructor(
    public readonly code: BackupImportErrorCode,
    message: string
  ) {
    super(message);
    this.name = "BackupImportError";
  }
}

export async function importUserData(
  db: PrismaClient,
  userId: string,
  rawFile: unknown,
  mode: ImportMode
): Promise<ImportSummary> {
  const parsed = parseBackupFile(rawFile);
  if (!parsed.ok) throw new BackupImportError(parsed.code, parsed.message);
  return importBackup(makeBackupDeps(db), userId, parsed.data, mode);
}
