"use server";

import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import { deps } from "@/lib/composition";
import { manualScanInputSchema } from "@/lib/body/manual";
import { BodyManualError, type BodyManualErrorCode } from "@/lib/body/model";
import { bodyGoalsInputSchema, parseBodyImport, type BodyImportErrorCode } from "@/lib/body/schema";
import {
  deleteBodyScan as deleteBodyScanUseCase,
  importBodyScans as importBodyScansUseCase,
  replaceBodyGoals,
  saveManualBodyScan as saveManualBodyScanUseCase,
} from "@/lib/body/use-cases";

export type BodyImportResult = {
  error: BodyImportErrorCode | "importFailed" | null;
  imported: number;
  replaced: number;
};

function revalidateBody() {
  revalidatePath("/body");
  revalidatePath("/dashboard");
}

export async function importBodyScans(rawFile: unknown): Promise<BodyImportResult> {
  const userId = await requireUserId();
  const parsed = parseBodyImport(rawFile);
  if (!parsed.ok) return { error: parsed.code, imported: 0, replaced: 0 };
  try {
    const { imported, replaced } = await importBodyScansUseCase(deps.body, userId, parsed.data);
    revalidateBody();
    return { error: null, imported, replaced };
  } catch (err) {
    console.error(err);
    return { error: "importFailed", imported: 0, replaced: 0 };
  }
}

export type ManualBodyScanResult =
  | { error: null; id: string }
  | { error: BodyManualErrorCode | "saveFailed"; id: null };

// Without `scanId` creates a manual scan; with it, edits that (manual) scan.
export async function saveManualBodyScan(input: unknown, scanId?: string): Promise<ManualBodyScanResult> {
  const userId = await requireUserId();
  const parsed = manualScanInputSchema.safeParse(input);
  if (!parsed.success) return { error: "invalid", id: null };
  try {
    const id = await saveManualBodyScanUseCase(deps.body, userId, parsed.data, scanId);
    revalidateBody();
    revalidatePath(`/body/${id}`);
    return { error: null, id };
  } catch (err) {
    if (err instanceof BodyManualError) return { error: err.code, id: null };
    console.error(err);
    return { error: "saveFailed", id: null };
  }
}

export async function deleteBodyScan(scanId: string) {
  const userId = await requireUserId();
  await deleteBodyScanUseCase(deps.body, userId, scanId);
  revalidateBody();
}

export async function saveBodyGoals(goals: unknown) {
  const userId = await requireUserId();
  await replaceBodyGoals(deps.body, userId, bodyGoalsInputSchema.parse(goals));
  revalidateBody();
}
