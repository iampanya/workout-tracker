import { notFound } from "next/navigation";
import { z } from "zod";
import { getTranslations } from "next-intl/server";
import { ListPlus } from "@phosphor-icons/react/ssr";
import { getAuthUser } from "@/lib/session";
import { deps } from "@/lib/composition";
import { getRoutineEditorView } from "@/lib/routines/use-cases";
import { toRepRange } from "@/lib/routines/rep-range";
import { EmptyState } from "@/components/ui/EmptyState";
import { RoutineExerciseRow } from "./RoutineExerciseRow";
import { AddExerciseToRoutine } from "./AddExerciseToRoutine";
import { StartRoutineButton } from "../StartRoutineButton";

export default async function RoutineEditorPage({
  params,
}: {
  params: Promise<{ routineId: string }>;
}) {
  const { routineId } = await params;
  const userId = (await getAuthUser())!.id;
  // A malformed id would make Postgres reject the uuid cast; it's a 404 like a missing routine.
  if (!z.string().uuid().safeParse(routineId).success) {
    notFound();
  }
  // null for a missing / not-owned routine → 404.
  const view = await getRoutineEditorView(deps.routines, userId, routineId);
  if (!view) {
    notFound();
  }
  const { routine, exercises, availableExercises: allExercises, recentExerciseIds } = view;
  const [t, tc] = await Promise.all([getTranslations("routines"), getTranslations("common")]);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold">{routine.name}</h1>
          <p className="text-sm text-muted">
            {tc("exercises", { count: exercises.length })}
          </p>
        </div>
        {exercises.length > 0 && (
          <StartRoutineButton
            routine={{ id: routine.id, name: routine.name }}
            className="shrink-0"
          />
        )}
      </div>

      {exercises.length === 0 ? (
        <EmptyState
          icon={<ListPlus className="h-6 w-6" />}
          title={t("editorEmptyTitle")}
          description={t("editorEmptyDescription")}
        />
      ) : (
        <div className="space-y-2">
          {exercises.map((entry, index) => (
            <RoutineExerciseRow
              key={entry.id}
              routineId={routineId}
              routineExerciseId={entry.id}
              name={entry.exercise.name}
              muscleGroup={entry.exercise.muscle_group}
              targetSets={entry.target_sets}
              repRange={toRepRange(entry.target_reps_min, entry.target_reps_max)}
              isFirst={index === 0}
              isLast={index === exercises.length - 1}
            />
          ))}
        </div>
      )}

      <AddExerciseToRoutine
        routineId={routineId}
        availableExercises={allExercises.map((exercise) => ({
          id: exercise.id,
          name: exercise.name,
          muscleGroup: exercise.muscle_group,
        }))}
        recentExerciseIds={recentExerciseIds}
        addedExerciseIds={exercises.map((entry) => entry.exercise.id)}
      />
    </div>
  );
}
