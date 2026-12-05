"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle, Plus, Trash, Trophy } from "@phosphor-icons/react/ssr";
import {
  logSet,
  updateSet,
  deleteSet,
  finishSession,
  discardSession,
  addExerciseToSession,
  removeExerciseFromSession,
} from "@/lib/actions/sessions";
import { computeSessionSummary, splitDuration } from "@/lib/sessions/summary";
import { formatPr, type PrRecord } from "@/lib/pr";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ExercisePicker, type ExerciseOption } from "@/components/ui/ExercisePicker";
import { createExerciseOption } from "@/components/exercises/createExerciseOption";
import { Toast } from "@/components/ui/Toast";
import { defaultWeightStep, nextTarget, type WeightStep } from "@/lib/insights/progression";
import { DEFAULT_REP_RANGE } from "@/lib/routines/rep-range";
import { ExerciseCard } from "./ExerciseCard";
import { RestTimer } from "./RestTimer";
import { SessionNotes } from "./SessionNotes";
import type { ExerciseEntry, SetEntry, SetValues } from "./types";

// The exercise to open first: the first one still short of its target (or with no sets),
// else the last one.
function initialExpandedId(list: ExerciseEntry[]): string | null {
  const next = list.find((ex) => {
    const working = ex.sets.filter((s) => !s.is_warmup).length;
    return ex.sets.length === 0 || (ex.targetSets !== null && working < ex.targetSets);
  });
  return (next ?? list[list.length - 1])?.sessionExerciseId ?? null;
}

// Minutes since the session started, ticking every 30s. Null until mounted so the server
// render and hydration agree (the clock differs between them).
function useElapsedMinutes(startedAt: string): number | null {
  const [minutes, setMinutes] = useState<number | null>(null);
  useEffect(() => {
    const start = Date.parse(startedAt);
    const update = () => setMinutes(Math.max(0, Math.floor((Date.now() - start) / 60000)));
    update();
    const interval = setInterval(update, 30_000);
    return () => clearInterval(interval);
  }, [startedAt]);
  return minutes;
}

export function LoggingClient({
  sessionId,
  sessionName,
  startedAt,
  initialNotes,
  initialExercises,
  availableExercises,
  recentExerciseIds,
}: {
  sessionId: string;
  sessionName: string;
  startedAt: string;
  initialNotes: string | null;
  initialExercises: ExerciseEntry[];
  availableExercises: ExerciseOption[];
  recentExerciseIds: string[];
}) {
  const router = useRouter();
  const tc = useTranslations("common");
  const t = useTranslations("log");
  const te = useTranslations("errors");
  const tp = useTranslations("picker");
  const format = useFormatter();
  const [exercises, setExercises] = useState(initialExercises);
  const [expandedId, setExpandedId] = useState(() => initialExpandedId(initialExercises));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [flashSetId, setFlashSetId] = useState<string | null>(null);
  const [restStartedAt, setRestStartedAt] = useState<number | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [discardPending, setDiscardPending] = useState(false);
  const [discardError, setDiscardError] = useState<string | null>(null);
  const [confirmRemoveExerciseId, setConfirmRemoveExerciseId] = useState<string | null>(null);
  const [removeExercisePending, setRemoveExercisePending] = useState(false);
  const [finishBlocked, setFinishBlocked] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  const [finishPending, setFinishPending] = useState(false);

  const elapsedMinutes = useElapsedMinutes(startedAt);
  const summary = computeSessionSummary(exercises);
  const dismissToast = useCallback(() => setToast(null), []);

  function setError(sessionExerciseId: string, message: string | null) {
    setErrors((prev) => {
      const next = { ...prev };
      if (message) next[sessionExerciseId] = message;
      else delete next[sessionExerciseId];
      return next;
    });
  }

  // Toast only when an earlier record was actually beaten — the first set ever logged for an
  // exercise is technically a "PR" but celebrating it is just noise.
  function announcePr(sessionExerciseId: string, pr: PrRecord, hadPriorPr: boolean) {
    if (!hadPriorPr) return;
    const exercise = exercises.find((ex) => ex.sessionExerciseId === sessionExerciseId);
    setToast(
      t("prToast", { name: exercise?.exerciseName ?? t("thisExercise"), pr: formatPr(pr) })
    );
  }

  function hasPriorPr(sessionExerciseId: string): boolean {
    return exercises.find((ex) => ex.sessionExerciseId === sessionExerciseId)?.pr != null;
  }

  const logSetMutation = useMutation({
    mutationFn: (vars: SetValues & { sessionExerciseId: string }) => logSet(vars),
    // The optimistic row's temporary id travels to onSuccess/onError via the mutation context.
    onMutate: (vars) => {
      const tempId = `temp-${Date.now()}-${Math.random()}`;
      const hadPriorPr = hasPriorPr(vars.sessionExerciseId);
      setError(vars.sessionExerciseId, null);
      setExercises((prev) =>
        prev.map((ex) =>
          ex.sessionExerciseId === vars.sessionExerciseId
            ? {
                ...ex,
                sets: [
                  ...ex.sets,
                  {
                    id: tempId,
                    set_number: (ex.sets[ex.sets.length - 1]?.set_number ?? 0) + 1,
                    weight_kg: vars.weightKg,
                    reps: vars.reps,
                    is_warmup: vars.isWarmup,
                    pending: true,
                  },
                ],
              }
            : ex
        )
      );
      return { tempId, hadPriorPr };
    },
    onSuccess: (result, vars, context) => {
      setExercises((prev) =>
        prev.map((ex) =>
          ex.sessionExerciseId === vars.sessionExerciseId
            ? {
                ...ex,
                sets: ex.sets.map((s) =>
                  s.id === context.tempId ? { ...result.set, pending: false } : s
                ),
                pr: result.isPr ? { weightKg: vars.weightKg, reps: vars.reps } : ex.pr,
              }
            : ex
        )
      );
      if (result.isPr) {
        announcePr(
          vars.sessionExerciseId,
          { weightKg: vars.weightKg, reps: vars.reps },
          context.hadPriorPr
        );
      }
      setRestStartedAt(Date.now());
      setFlashSetId(result.set.id);
      setTimeout(() => setFlashSetId((id) => (id === result.set.id ? null : id)), 900);
    },
    onError: (err, vars, context) => {
      console.error(err);
      setExercises((prev) =>
        prev.map((ex) =>
          ex.sessionExerciseId === vars.sessionExerciseId
            ? { ...ex, sets: ex.sets.filter((s) => s.id !== context?.tempId) }
            : ex
        )
      );
      setError(vars.sessionExerciseId, te("saveSetOffline"));
    },
  });

  const updateSetMutation = useMutation({
    mutationFn: (vars: SetValues & { setId: string; sessionExerciseId: string }) =>
      updateSet(vars.setId, { weightKg: vars.weightKg, reps: vars.reps, isWarmup: vars.isWarmup }),
    onMutate: (vars) => ({ hadPriorPr: hasPriorPr(vars.sessionExerciseId) }),
    onSuccess: (result, vars, context) => {
      setExercises((prev) =>
        prev.map((ex) =>
          ex.sessionExerciseId === vars.sessionExerciseId
            ? {
                ...ex,
                sets: ex.sets.map((s) => (s.id === vars.setId ? { ...result.set } : s)),
                pr: result.isPr ? { weightKg: vars.weightKg, reps: vars.reps } : ex.pr,
              }
            : ex
        )
      );
      if (result.isPr) {
        announcePr(
          vars.sessionExerciseId,
          { weightKg: vars.weightKg, reps: vars.reps },
          context.hadPriorPr
        );
      }
    },
  });

  function handleAddSet(sessionExerciseId: string, values: SetValues) {
    logSetMutation.mutate({ sessionExerciseId, ...values });
  }

  async function handleUpdateSet(sessionExerciseId: string, set: SetEntry, values: SetValues) {
    setError(sessionExerciseId, null);
    try {
      await updateSetMutation.mutateAsync({ setId: set.id, sessionExerciseId, ...values });
      return true;
    } catch (err) {
      console.error(err);
      setError(sessionExerciseId, te("saveSet"));
      return false;
    }
  }

  async function handleDeleteSet(sessionExerciseId: string, set: SetEntry) {
    setError(sessionExerciseId, null);
    setExercises((prev) =>
      prev.map((ex) =>
        ex.sessionExerciseId === sessionExerciseId
          ? { ...ex, sets: ex.sets.filter((s) => s.id !== set.id) }
          : ex
      )
    );
    try {
      await deleteSet(set.id);
    } catch (err) {
      setExercises((prev) =>
        prev.map((ex) =>
          ex.sessionExerciseId === sessionExerciseId
            ? { ...ex, sets: [...ex.sets, set].sort((a, b) => a.set_number - b.set_number) }
            : ex
        )
      );
      console.error(err);
      setError(sessionExerciseId, te("deleteSet"));
    }
  }

  // Errors propagate to ExercisePicker, which shows them in the sheet and serializes adds.
  async function handleAddExercise(exercise: ExerciseOption) {
    const added = await addExerciseToSession(sessionId, exercise.id);
    const weightStep = added.weightStep ?? defaultWeightStep(exercise.muscleGroup);
    setExercises((prev) => [
      ...prev,
      {
        sessionExerciseId: added.id,
        exerciseId: exercise.id,
        exerciseName: exercise.name,
        sets: [],
        pr: added.pr,
        lastSession: added.lastSession,
        targetSets: null,
        target: nextTarget(added.recentSessions, DEFAULT_REP_RANGE, weightStep.kg),
        repRange: DEFAULT_REP_RANGE,
        recentSessions: added.recentSessions,
        weightStep,
      },
    ]);
    setExpandedId(added.id);
  }

  // A step belongs to the exercise, so it applies to every entry of it in this session.
  function handleWeightStepSaved(exerciseId: string, weightStep: WeightStep) {
    setExercises((prev) =>
      prev.map((ex) =>
        ex.exerciseId === exerciseId
          ? { ...ex, weightStep, target: nextTarget(ex.recentSessions, ex.repRange, weightStep.kg) }
          : ex
      )
    );
  }

  function requestRemoveExercise(exercise: ExerciseEntry) {
    setError(exercise.sessionExerciseId, null);
    if (exercise.sets.length > 0) {
      setConfirmRemoveExerciseId(exercise.sessionExerciseId);
    } else {
      handleRemoveExercise(exercise.sessionExerciseId);
    }
  }

  async function handleRemoveExercise(sessionExerciseId: string) {
    const index = exercises.findIndex((e) => e.sessionExerciseId === sessionExerciseId);
    const removed = exercises[index];
    if (!removed) return;
    setRemoveExercisePending(true);
    setExercises((prev) => prev.filter((e) => e.sessionExerciseId !== sessionExerciseId));
    try {
      await removeExerciseFromSession(sessionExerciseId);
      setConfirmRemoveExerciseId(null);
    } catch (err) {
      // Roll back to the original position so ordering is preserved.
      setExercises((prev) => {
        const next = [...prev];
        next.splice(index, 0, removed);
        return next;
      });
      setConfirmRemoveExerciseId(null);
      console.error(err);
      setError(sessionExerciseId, te("removeExercise"));
    } finally {
      setRemoveExercisePending(false);
    }
  }

  async function handleFinish() {
    if (exercises.length === 0) {
      setFinishBlocked(true);
      setFinishError(t("finishNoExercises"));
      return;
    }
    const emptyExercises = exercises.filter((e) => e.sets.length === 0);
    if (emptyExercises.length > 0) {
      setFinishBlocked(true);
      setFinishError(
        t("finishEmptyExercises", { names: emptyExercises.map((e) => e.exerciseName).join(", ") })
      );
      return;
    }
    setFinishBlocked(false);
    setFinishError(null);
    setFinishPending(true);
    try {
      await finishSession(sessionId);
      // The summary card sits at the top; a long workout leaves us scrolled far down, and the
      // router keeps the position when the new page's top is partly on screen.
      window.scrollTo({ top: 0 });
      router.push(`/history/${sessionId}?finished=1`);
    } catch (err) {
      console.error(err);
      setFinishError(te("finishWorkout"));
      setFinishPending(false);
    }
  }

  async function handleDiscard() {
    setDiscardPending(true);
    setDiscardError(null);
    try {
      await discardSession(sessionId);
      router.push("/dashboard");
    } catch (err) {
      console.error(err);
      setDiscardError(te("discardWorkout"));
      setDiscardPending(false);
    }
  }

  const resting = restStartedAt !== null;
  const compactFinish = resting || exercises.length === 0;
  const removeTarget =
    exercises.find((e) => e.sessionExerciseId === confirmRemoveExerciseId) ?? null;

  return (
    <div className="space-y-4">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold">{sessionName}</h1>
          <p className="mt-0.5 text-sm text-muted tabular-nums">
            {tc("exercises", { count: summary.exerciseCount })} ·{" "}
            {tc("sets", { count: summary.setCount })}
            {summary.totalVolumeKg > 0 && ` · ${format.number(summary.totalVolumeKg)} kg`}
            {elapsedMinutes !== null &&
              ` · ${elapsedMinutes > 0 ? tc("duration", splitDuration(elapsedMinutes)) : t("justStarted")}`}
          </p>
        </div>
        <IconButton
          icon={<Trash className="h-5 w-5" />}
          aria-label={t("discardLabel")}
          variant="danger"
          className="-mr-2 shrink-0"
          onClick={() => {
            setDiscardError(null);
            setConfirmDiscard(true);
          }}
        />
      </header>

      <div className="space-y-3">
        {exercises.map((exercise) => (
          <ExerciseCard
            key={exercise.sessionExerciseId}
            exercise={exercise}
            expanded={expandedId === exercise.sessionExerciseId}
            blocked={finishBlocked && exercise.sets.length === 0}
            error={errors[exercise.sessionExerciseId] ?? null}
            flashSetId={flashSetId}
            savingSetId={
              updateSetMutation.isPending ? (updateSetMutation.variables?.setId ?? null) : null
            }
            onExpand={() => setExpandedId(exercise.sessionExerciseId)}
            onAddSet={(values) => handleAddSet(exercise.sessionExerciseId, values)}
            onUpdateSet={(set, values) => handleUpdateSet(exercise.sessionExerciseId, set, values)}
            onDeleteSet={(set) => handleDeleteSet(exercise.sessionExerciseId, set)}
            onRemove={() => requestRemoveExercise(exercise)}
            onWeightStepSaved={(step) => handleWeightStepSaved(exercise.exerciseId, step)}
          />
        ))}
      </div>

      {exercises.length === 0 && (
        <p className="text-center text-sm text-muted">
          {t("noExercises")}
        </p>
      )}

      <SessionNotes sessionId={sessionId} initialNotes={initialNotes} />

      {/* Sticky action bar: rest timer + Finish + Add exercise, kept in reach however long the
          workout gets. Add exercise lives here, not after the list, because a bottom-sticky bar
          covers whatever sits just above it until you scroll to the very end; it's the most
          frequent action, so it gets the biggest target in the thumb's corner (far right). Sits
          just above the mobile BottomNav (whose log FAB is hidden on this screen). */}
      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 lg:bottom-4">
        <div className="flex items-center gap-2 rounded-2xl border border-border bg-surface/95 p-2 shadow-lg backdrop-blur">
          <RestTimer startedAt={restStartedAt} onClear={() => setRestStartedAt(null)} />
          {/* A running rest timer (or the labelled Add) leaves no room for "Finish" on a phone,
              so it collapses to its icon then — finishing is rare mid-rest or with no exercises.
              Outlined, so it doesn't read like the filled "+" right next to it: Finish has no
              confirm step. `!`: size="lg" adds px-5, which would win and squeeze the icon. */}
          {compactFinish ? (
            <Button
              variant="successOutline"
              size="lg"
              icon={<CheckCircle className="h-5 w-5" />}
              aria-label={t("finish")}
              loading={finishPending}
              onClick={handleFinish}
              className="ml-auto w-12 shrink-0 px-0!"
            />
          ) : (
            <Button
              variant="success"
              size="lg"
              icon={<CheckCircle className="h-5 w-5 shrink-0" />}
              loading={finishPending}
              onClick={handleFinish}
              // nowrap: on a 360px phone it's ~10px short and would break "จบการฝึก" onto two
              // lines; the overflow just eats into its own padding instead.
              className="min-w-0 flex-1 whitespace-nowrap"
            >
              {t("finish")}
            </Button>
          )}
          {availableExercises.length > 0 && (
            <ExercisePicker
              exercises={availableExercises}
              recentIds={recentExerciseIds}
              addedIds={exercises.map((e) => e.exerciseId)}
              onAdd={handleAddExercise}
              onCreate={createExerciseOption}
              trigger={(open) =>
                // Labelled while the workout is empty — it's the only next step.
                exercises.length === 0 ? (
                  <Button
                    size="lg"
                    icon={<Plus className="h-5 w-5" />}
                    onClick={open}
                    className="ml-1 min-w-0 flex-1"
                  >
                    {tp("addExercise")}
                  </Button>
                ) : resting ? (
                  // The running timer leaves no room for the label (same as Finish).
                  <Button
                    size="lg"
                    icon={<Plus className="h-5 w-5" weight="bold" />}
                    aria-label={tp("addExercise")}
                    onClick={open}
                    className="ml-1 w-14 shrink-0 px-0!"
                  />
                ) : (
                  // Tighter padding so it fits beside the labelled Finish on a 375px phone.
                  <Button
                    size="lg"
                    icon={<Plus className="h-4 w-4" weight="bold" />}
                    onClick={open}
                    className="ml-1 shrink-0 px-3!"
                  >
                    {tp("addExercise")}
                  </Button>
                )
              }
            />
          )}
        </div>
      </div>

      <Toast
        message={toast}
        tone="success"
        icon={<Trophy className="h-5 w-5" weight="fill" />}
        onDismiss={dismissToast}
      />
      <ConfirmDialog
        open={confirmDiscard}
        title={t("discardTitle")}
        description={
          discardError ? (
            <span className="text-danger">{discardError}</span>
          ) : (
            t("discardDescription")
          )
        }
        confirmLabel={t("discard")}
        cancelLabel={tc("keepGoing")}
        tone="danger"
        loading={discardPending}
        onConfirm={handleDiscard}
        onCancel={() => setConfirmDiscard(false)}
      />
      <ConfirmDialog
        open={finishError !== null}
        title={t("cantFinish")}
        description={finishError}
        confirmLabel={t("gotIt")}
        hideCancel
        onConfirm={() => setFinishError(null)}
        onCancel={() => setFinishError(null)}
      />
      <ConfirmDialog
        open={removeTarget !== null}
        title={t("removeTitle")}
        description={
          removeTarget &&
          t("removeDescription", { name: removeTarget.exerciseName, count: removeTarget.sets.length })
        }
        confirmLabel={tc("remove")}
        tone="danger"
        loading={removeExercisePending}
        onConfirm={() => removeTarget && handleRemoveExercise(removeTarget.sessionExerciseId)}
        onCancel={() => setConfirmRemoveExerciseId(null)}
      />
    </div>
  );
}
