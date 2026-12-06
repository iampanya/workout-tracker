import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getAuthUser } from "@/lib/session";
import { deps } from "@/lib/composition";
import { getLoggingView } from "@/lib/sessions/use-cases";
import { sessionDisplayName } from "@/lib/sessions/history";
import { formatShortDate } from "@/lib/format/dates";
import { isUuid } from "@/lib/validation";
import { QueryProvider } from "./QueryProvider";
import { LoggingClient } from "./LoggingClient";

export default async function LogSessionPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;
  if (!isUuid(sessionId)) {
    notFound();
  }
  const userId = (await getAuthUser())!.id;

  // Scoped to the caller: another user's session (or an unknown id) comes back null → 404.
  const view = await getLoggingView(deps.sessions, userId, sessionId);
  if (!view) {
    notFound();
  }
  const { session, availableExercises, recentExerciseIds } = view;
  const tc = await getTranslations("common");
  const locale = await getLocale();
  const displayName = sessionDisplayName(
    { name: session.name, routineName: session.routineName },
    tc("freeformWorkout")
  );
  const exercises = view.exercises.map((exercise) => ({
    ...exercise,
    // Formatted on the server: Node and the browser disagree on Thai short weekdays (hydration).
    lastSession: exercise.lastSession
      ? { ...exercise.lastSession, dateLabel: formatShortDate(exercise.lastSession.sessionDate, locale) }
      : null,
  }));

  return (
    <QueryProvider>
      <LoggingClient
        sessionId={sessionId}
        sessionName={displayName}
        startedAt={session.startedAt}
        initialNotes={session.notes}
        initialExercises={exercises}
        availableExercises={availableExercises.map((exercise) => ({
          id: exercise.id,
          name: exercise.name,
          muscleGroup: exercise.muscle_group,
        }))}
        recentExerciseIds={recentExerciseIds}
      />
    </QueryProvider>
  );
}
