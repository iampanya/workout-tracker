"use server";

import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import { deps } from "@/lib/composition";
import {
  parseBackupFile,
  type BackupFile,
  type BackupImportErrorCode,
  type ImportMode,
  type ImportSummary,
} from "@/lib/backup/model";
import { exportBackup as exportBackupUseCase, importBackup as importBackupUseCase } from "@/lib/backup/use-cases";

export async function exportBackup(): Promise<BackupFile> {
  const userId = await requireUserId();
  return exportBackupUseCase(deps.backup, userId);
}

export type ImportErrorCode = BackupImportErrorCode | "importFailed";
export type ImportResult = { error: ImportErrorCode | null; summary: ImportSummary | null };

export async function importBackup(rawFile: unknown, mode: ImportMode): Promise<ImportResult> {
  const userId = await requireUserId();
  const parsed = parseBackupFile(rawFile);
  if (!parsed.ok) return { error: parsed.code, summary: null };

  let summary: ImportSummary;
  try {
    summary = await importBackupUseCase(deps.backup, userId, parsed.data, mode);
  } catch (err) {
    console.error(err);
    return { error: "importFailed", summary: null };
  }

  // A restore/merge can touch every list in the app.
  revalidatePath("/dashboard");
  revalidatePath("/history");
  revalidatePath("/routines");
  revalidatePath("/exercises");
  return { error: null, summary };
}
