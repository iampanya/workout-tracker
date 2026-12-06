import Link from "next/link";
import { CaretRight, ListChecks } from "@phosphor-icons/react/ssr";
import { getTranslations } from "next-intl/server";
import { getAuthUser } from "@/lib/session";
import { deps } from "@/lib/composition";
import { listRoutines } from "@/lib/routines/use-cases";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { CreateRoutineForm } from "./CreateRoutineForm";
import { DeleteRoutineButton } from "./DeleteRoutineButton";
import { RoutinePreviewText } from "@/components/routines/RoutinePreviewText";
import { StartRoutineButton } from "./StartRoutineButton";

export default async function RoutinesPage() {
  const user = await getAuthUser();
  const routines = await listRoutines(deps.routines, user!.id);
  const t = await getTranslations("routines");

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <CreateRoutineForm />
      {routines.length === 0 ? (
        <EmptyState
          icon={<ListChecks className="h-6 w-6" />}
          title={t("emptyTitle")}
          description={t("emptyDescription")}
        />
      ) : (
        <div className="space-y-2">
          {routines.map((routine) => (
            <Card key={routine.id} padding={false} className="flex items-center gap-1 pr-2">
              <Link
                href={`/routines/${routine.id}`}
                className="flex min-w-0 flex-1 items-center justify-between gap-2 p-4"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{routine.name}</span>
                  <span className="block truncate text-sm text-muted">
                    <RoutinePreviewText routine={routine} />
                  </span>
                </span>
                <CaretRight className="h-4 w-4 shrink-0 text-muted" />
              </Link>
              {routine.exerciseCount > 0 && (
                <StartRoutineButton routine={{ id: routine.id, name: routine.name }} compact />
              )}
              <DeleteRoutineButton routineId={routine.id} routineName={routine.name} />
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
