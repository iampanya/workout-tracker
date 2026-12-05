"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  CaretDown,
  ClockCounterClockwise,
  PencilSimple,
  Plus,
  Sliders,
  Target,
  Trash,
  Trophy,
} from "@phosphor-icons/react/ssr";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { IconButton } from "@/components/ui/IconButton";
import { formatLastSets, prefillFromLast } from "@/lib/sessions/last-session";
import { countSets, topWorkingSet, workingSetNumbers } from "@/lib/sessions/summary";
import { formatShortDate } from "@/lib/format/dates";
import { formatPr } from "@/lib/pr";
import { WeightStepSheet } from "@/components/exercises/WeightStepSheet";
import type { WeightStep } from "@/lib/insights/progression";
import { SetEditor } from "./SetEditor";
import { WarmupToggle, WeightRepsFields, isValidSetInput } from "./SetForm";
import type { ExerciseEntry, SetEntry, SetFormInput, SetValues } from "./types";

// Starting values for the "add set" form: repeat the last set logged today, else the
// next-session target, else the first working set from last time, else blank.
function initialInput(exercise: ExerciseEntry): SetFormInput {
  const lastSet = exercise.sets[exercise.sets.length - 1];
  if (lastSet)
    return { weight: String(lastSet.weight_kg), reps: String(lastSet.reps), warmup: false };
  if (exercise.target)
    return { weight: String(exercise.target.weightKg), reps: String(exercise.target.reps), warmup: false };
  const prefill = prefillFromLast(exercise.lastSession);
  return prefill ? { ...prefill, warmup: false } : { weight: "", reps: "", warmup: false };
}

function LastTimeHint({ exercise }: { exercise: ExerciseEntry }) {
  const locale = useLocale();
  const t = useTranslations("log");
  const last = exercise.lastSession;
  if (!last || last.sets.length === 0) return null;
  return (
    <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
      <ClockCounterClockwise className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="truncate">
        {t("lastTime", { date: last.dateLabel ?? formatShortDate(last.sessionDate, locale), sets: formatLastSets(last.sets) })}
      </span>
    </p>
  );
}

function TargetHint({ exercise, onEditStep }: { exercise: ExerciseEntry; onEditStep: () => void }) {
  const t = useTranslations("log");
  const tw = useTranslations("weightStep");
  const { target, repRange, weightStep } = exercise;
  if (!target) return null;
  const reason = {
    addReps: t("targetReason.addReps"),
    addWeight: t("targetReason.addWeight", { max: repRange.max }),
    reset: t("targetReason.reset", { min: repRange.min }),
    repsOnly: t("targetReason.repsOnly"),
  }[target.reason];
  return (
    <p className="mt-0.5 flex items-start gap-1 text-xs text-accent">
      <Target className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="min-w-0">
        {t("target", { weight: target.weightKg, reps: target.reps })} · {reason}
        {/* Bodyweight targets (repsOnly) never change weight, so the step is irrelevant there. */}
        {target.reason !== "repsOnly" && (
          <>
            {" "}
            <button
              type="button"
              onClick={onEditStep}
              className="ml-0.5 inline-flex min-h-6 items-center gap-1 rounded-full border border-accent/40 px-2 align-middle text-[11px] font-medium [touch-action:manipulation] hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Sliders className="h-3 w-3" aria-hidden />
              {weightStep.source === "custom"
                ? tw("chip", { kg: weightStep.kg })
                : tw("chipAuto", { kg: weightStep.kg })}
            </button>
          </>
        )}
      </span>
    </p>
  );
}

export function ExerciseCard({
  exercise,
  expanded,
  blocked,
  error,
  flashSetId,
  savingSetId,
  onExpand,
  onAddSet,
  onUpdateSet,
  onDeleteSet,
  onRemove,
  onWeightStepSaved,
}: {
  exercise: ExerciseEntry;
  expanded: boolean;
  blocked: boolean;
  error: string | null;
  flashSetId: string | null;
  savingSetId: string | null;
  onExpand: () => void;
  onAddSet: (values: SetValues) => void;
  onUpdateSet: (set: SetEntry, values: SetValues) => Promise<boolean>;
  onDeleteSet: (set: SetEntry) => void;
  onRemove: () => void;
  onWeightStepSaved: (step: WeightStep) => void;
}) {
  const tc = useTranslations("common");
  const t = useTranslations("log");
  const [input, setInput] = useState<SetFormInput>(() => initialInput(exercise));
  const [editingSetId, setEditingSetId] = useState<string | null>(null);
  const [stepSheetOpen, setStepSheetOpen] = useState(false);
  // A new target (the weight step changed) re-prefills the add-set form, but only while nothing
  // is logged yet; after that the form repeats the last set. Adjusting state during render is
  // React's pattern for "reset when a prop changes" (no effect, no flash of the old value).
  const [prefilledTarget, setPrefilledTarget] = useState(exercise.target);
  // Compared by value: a recomputed target with the same weight and reps must not overwrite typing.
  if (
    exercise.target?.weightKg !== prefilledTarget?.weightKg ||
    exercise.target?.reps !== prefilledTarget?.reps
  ) {
    setPrefilledTarget(exercise.target);
    if (exercise.sets.length === 0) setInput(initialInput(exercise));
  }

  const workingSets = exercise.sets.filter((s) => !s.is_warmup).length;
  const hasPendingSet = exercise.sets.some((s) => s.pending);
  const top = topWorkingSet(exercise.sets);
  const setNumbers = workingSetNumbers(exercise.sets);
  const ringClass = blocked ? "ring-2 ring-danger" : "";

  const progress =
    exercise.targetSets !== null ? (
      <Badge tone={workingSets >= exercise.targetSets ? "success" : "neutral"}>
        {t("targetProgress", { done: workingSets, target: exercise.targetSets })}
      </Badge>
    ) : null;

  if (!expanded) {
    return (
      <Card padding={false} className={ringClass}>
        <button
          type="button"
          onClick={onExpand}
          aria-expanded={false}
          className="flex w-full items-center justify-between gap-3 rounded-2xl p-4 text-left [touch-action:manipulation] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0">
            <span className="flex items-center gap-2 font-medium">
              <span className="truncate">{exercise.exerciseName}</span>
              {progress}
            </span>
            <span className="block truncate text-sm text-muted">
              {exercise.sets.length > 0
                ? `${tc("setCount", countSets(exercise.sets))}${
                    top ? ` · ${t("topSet", { weight: top.weight_kg, reps: top.reps })}` : ""
                  }`
                : exercise.lastSession && exercise.lastSession.sets.length > 0
                  ? t("notStartedLast", { sets: formatLastSets(exercise.lastSession.sets) })
                  : t("notStarted")}
            </span>
            {blocked && (
              <span className="block text-sm text-danger">{t("blocked")}</span>
            )}
          </span>
          <CaretDown className="h-4 w-4 shrink-0 text-muted" />
        </button>
      </Card>
    );
  }

  return (
    <Card className={ringClass}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-medium">{exercise.exerciseName}</h2>
            {progress}
            {exercise.pr !== null && (
              <Badge tone="success" icon={<Trophy className="h-3 w-3" />}>
                PR {formatPr(exercise.pr)}
              </Badge>
            )}
          </div>
          <LastTimeHint exercise={exercise} />
          <TargetHint exercise={exercise} onEditStep={() => setStepSheetOpen(true)} />
        </div>
        <IconButton
          icon={<Trash className="h-4 w-4" />}
          aria-label={t("removeExerciseLabel", { name: exercise.exerciseName })}
          variant="danger"
          onClick={onRemove}
          className="-mr-2 -mt-2 shrink-0"
        />
      </div>

      <WeightStepSheet
        open={stepSheetOpen}
        onClose={() => setStepSheetOpen(false)}
        exerciseId={exercise.exerciseId}
        weightStep={exercise.weightStep}
        onSaved={onWeightStepSaved}
      />

      {blocked && (
        <p className="mt-1 text-sm text-danger">
          {t("blockedBeforeFinish")}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 rounded-lg bg-danger/15 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      {exercise.sets.length > 0 && (
        <div className="mt-3">
          <div className="grid grid-cols-[2.25rem_1fr_1fr_1.25rem] gap-x-3 px-2 pb-1 text-[11px] uppercase tracking-wide text-muted">
            <span>{tc("setColumn")}</span>
            <span className="text-right">{tc("weightColumn")}</span>
            <span className="text-right">{tc("repsColumn")}</span>
            <span aria-hidden />
          </div>
          <ul className="space-y-0.5">
            {exercise.sets.map((set, i) => (
              <li key={set.id} className={set.pending ? "opacity-50" : ""}>
                {editingSetId === set.id ? (
                  <SetEditor
                    set={set}
                    setNumber={setNumbers[i]}
                    saving={savingSetId === set.id}
                    onCancel={() => setEditingSetId(null)}
                    onDelete={() => {
                      setEditingSetId(null);
                      onDeleteSet(set);
                    }}
                    onSave={async (values) => {
                      if (await onUpdateSet(set, values)) setEditingSetId(null);
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    disabled={set.pending}
                    onClick={() => setEditingSetId(set.id)}
                    aria-label={
                      set.is_warmup
                        ? t("editWarmupLabel", { weight: set.weight_kg, reps: set.reps })
                        : t("editSetLabel", {
                            number: setNumbers[i] ?? 0,
                            weight: set.weight_kg,
                            reps: set.reps,
                          })
                    }
                    className={`grid min-h-11 w-full grid-cols-[2.25rem_1fr_1fr_1.25rem] items-center gap-x-3 rounded-lg px-2 text-sm transition-colors duration-700 [touch-action:manipulation] hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none ${
                      flashSetId === set.id ? "bg-success/15" : ""
                    } ${set.is_warmup ? "text-muted" : ""}`}
                  >
                    <span className="text-left tabular-nums text-muted">
                      {set.is_warmup ? <Badge tone="neutral">W</Badge> : setNumbers[i]}
                    </span>
                    <span className="text-right font-mono tabular-nums">{set.weight_kg} kg</span>
                    <span className="text-right font-mono tabular-nums">{set.reps}</span>
                    <PencilSimple className="h-3.5 w-3.5 text-muted" aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div
        className={`mt-3 flex flex-col gap-3 ${
          exercise.sets.length > 0 ? "border-t border-border pt-3" : ""
        }`}
      >
        <WeightRepsFields value={input} onChange={setInput} />
        <div className="flex items-center justify-between gap-2">
          <WarmupToggle
            checked={input.warmup}
            onChange={(warmup) => setInput((prev) => ({ ...prev, warmup }))}
          />
          <Button
            variant="primary"
            icon={<Plus className="h-4 w-4" />}
            loading={hasPendingSet}
            disabled={!isValidSetInput(input)}
            onClick={() => {
              onAddSet({
                weightKg: Number(input.weight),
                reps: Number(input.reps),
                isWarmup: input.warmup,
              });
              setInput((prev) => ({ ...prev, warmup: false }));
            }}
          >
            {t("addSet")}
          </Button>
        </div>
      </div>
    </Card>
  );
}
