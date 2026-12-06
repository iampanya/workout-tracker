import Link from "next/link";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { CaretRight, ClockCounterClockwise, Play } from "@phosphor-icons/react/ssr";
import { getAuthUser } from "@/lib/session";
import { deps } from "@/lib/composition";
import { getTodayString } from "@/lib/date";
import { sessionDisplayName, type CompletedSessionListItem } from "@/lib/sessions/model";
import { listCompletedSessions } from "@/lib/sessions/use-cases";
import { splitDuration } from "@/lib/sessions/summary";
import { formatMonthHeading, formatRelativeDate } from "@/lib/format/dates";
import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { DeleteHistorySessionButton } from "./DeleteHistorySessionButton";

const PAGE_SIZE = 30;

function groupByMonth(sessions: CompletedSessionListItem[], locale: string) {
  const groups: { heading: string; sessions: CompletedSessionListItem[] }[] = [];
  for (const session of sessions) {
    const heading = formatMonthHeading(session.session_date, locale);
    const last = groups[groups.length - 1];
    if (last?.heading === heading) last.sessions.push(session);
    else groups.push({ heading, sessions: [session] });
  }
  return groups;
}

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // "Show more" grows ?show by a page; fetch one extra row to know whether more exist.
  const requested = Number((await searchParams).show);
  const show = Number.isInteger(requested) && requested > 0 ? requested : PAGE_SIZE;
  const user = await getAuthUser();
  const rows = await listCompletedSessions(deps.sessions, user!.id, { take: show + 1 });
  const hasMore = rows.length > show;
  const sessions = rows.slice(0, show);
  const today = getTodayString();
  const [locale, tc, t, format] = await Promise.all([
    getLocale(),
    getTranslations("common"),
    getTranslations("history"),
    getFormatter(),
  ]);
  const relativeLabels = { today: tc("today"), yesterday: tc("yesterday") };
  const freeform = tc("freeformWorkout");

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      {sessions.length === 0 ? (
        <EmptyState
          icon={<ClockCounterClockwise className="h-6 w-6" />}
          title={t("emptyTitle")}
          description={t("emptyDescription")}
          action={
            <ButtonLink href="/log" icon={<Play className="h-4 w-4" weight="fill" />}>
              {t("startWorkout")}
            </ButtonLink>
          }
        />
      ) : (
        <>
          {groupByMonth(sessions, locale).map((group) => (
            <section key={group.heading} className="space-y-2">
              <h2 className="text-xs font-medium uppercase tracking-wide text-muted">
                {group.heading}
              </h2>
              {group.sessions.map((session) => (
                <Card
                  key={session.id}
                  padding={false}
                  className="flex items-center justify-between gap-2"
                >
                  <Link
                    href={`/history/${session.id}`}
                    className="flex min-w-0 flex-1 items-center justify-between gap-2 p-4"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {sessionDisplayName(session, freeform)}
                      </span>
                      <span className="block text-sm text-muted">
                        {formatRelativeDate(session.session_date, today, locale, relativeLabels)}
                        {session.stats.durationMin !== null &&
                          ` · ${tc("duration", splitDuration(session.stats.durationMin))}`}
                      </span>
                      <span className="block truncate text-sm text-muted tabular-nums">
                        {tc("exercises", { count: session.stats.exerciseCount })} ·{" "}
                        {tc("sets", { count: session.stats.setCount })} ·{" "}
                        {format.number(session.stats.volumeKg)} kg
                      </span>
                    </span>
                    <CaretRight className="h-4 w-4 shrink-0 text-muted" />
                  </Link>
                  <div className="pr-2">
                    <DeleteHistorySessionButton
                      sessionId={session.id}
                      sessionName={sessionDisplayName(session, freeform)}
                    />
                  </div>
                </Card>
              ))}
            </section>
          ))}
          {hasMore && (
            <ButtonLink
              href={`/history?show=${show + PAGE_SIZE}`}
              scroll={false}
              variant="secondary"
              className="w-full"
            >
              {t("showMore")}
            </ButtonLink>
          )}
        </>
      )}
    </div>
  );
}
