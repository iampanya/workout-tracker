// Pure assembly of the logging screen's per-exercise view: sets, PR, last session, routine
// targets and the next-session target. DB-free so it runs under `npm test`; the loader in
// logging.ts fetches the inputs. Presentation (dateLabel, translated names) stays in the page.

import type { PrRecord } from "@/lib/pr";
import { defaultWeightStep, nextTarget, type NextTarget, type WeightStep } from "@/lib/insights/progression";
import { DEFAULT_REP_RANGE, type RepRange } from "@/lib/routines/rep-range";
import type { LastSession } from "./last-session";

export type LoggingSetRow = { set_number: number; weight_kg: unknown };

export type LoggingSessionExerciseRow<S extends LoggingSetRow> = {
  id: string;
  exercise_id: string;
  exercises: { name: string; muscle_group: string | null };
  sets: S[];
};

export type LoggingTarget = { targetSets: number | null; repRange: RepRange | null };

export type LoggingExercise<S extends LoggingSetRow> = {
  sessionExerciseId: string;
  exerciseId: string;
  exerciseName: string;
  // weight_kg is a Postgres numeric (Prisma Decimal) on the way in, a plain number on the way out.
  sets: (Omit<S, "weight_kg"> & { weight_kg: number })[];
  pr: PrRecord | null;
  lastSession: LastSession | null;
  targetSets: number | null;
  target: NextTarget | null;
  repRange: RepRange;
  recentSessions: LastSession[];
  weightStep: WeightStep;
};

export function buildLoggingExercises<S extends LoggingSetRow>(input: {
  sessionExercises: LoggingSessionExerciseRow<S>[];
  priorPrs: Record<string, PrRecord>;
  recentSessions: Record<string, LastSession[]>;
  routineTargets: Record<string, LoggingTarget>;
  weightSteps: Record<string, WeightStep>;
}): LoggingExercise<S>[] {
  const { sessionExercises, priorPrs, recentSessions, routineTargets, weightSteps } = input;
  return sessionExercises.map((se) => {
    const recent = recentSessions[se.exercise_id] ?? [];
    const routineTarget = routineTargets[se.exercise_id];
    const repRange = routineTarget?.repRange ?? DEFAULT_REP_RANGE;
    const weightStep = weightSteps[se.exercise_id] ?? defaultWeightStep(se.exercises.muscle_group);
    return {
      sessionExerciseId: se.id,
      exerciseId: se.exercise_id,
      exerciseName: se.exercises.name,
      sets: [...se.sets]
        .sort((a, b) => a.set_number - b.set_number)
        .map((s) => ({ ...s, weight_kg: Number(s.weight_kg) })),
      pr: priorPrs[se.exercise_id] ?? null,
      lastSession: recent[0] ?? null,
      targetSets: routineTarget?.targetSets ?? null,
      target: nextTarget(recent, repRange, weightStep.kg),
      repRange,
      recentSessions: recent,
      weightStep,
    };
  });
}
