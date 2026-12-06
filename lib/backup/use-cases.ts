// Backup use cases: fn(deps, userId, ...). The action parses the raw file (parseBackupFile in
// ./model) and returns its error code itself; these take the parsed file.

import { toBackupFile, type BackupFile, type ImportMode, type ImportSummary } from "./model";
import type { BackupDeps } from "./ports";

export async function exportBackup(deps: BackupDeps, userId: string): Promise<BackupFile> {
  return toBackupFile(await deps.backup.exportData(userId), deps.clock.now());
}

// merge keeps existing rows (re-importing a file into its own account writes nothing); replace
// wipes the caller's data first. Atomic either way.
export async function importBackup(
  deps: Pick<BackupDeps, "backup">,
  userId: string,
  file: BackupFile,
  mode: ImportMode
): Promise<ImportSummary> {
  return deps.backup.importPayload(userId, file, mode);
}
