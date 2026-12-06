import { Prisma, type PrismaClient, type sessions } from "@prisma/client";
import { getTodayString, toDateOnlyString } from "@/lib/date";
import { toCompletedSession } from "@/lib/sessions/serialize";
import type { InProgressSession, SessionPr } from "@/lib/sessions/model";
// Until the read side moves behind ports (phase 6), the dashboard builds sessions deps itself.
import { makeSessionDeps } from "@/lib/sessions/prisma-adapter";
import { getSessionPrs } from "@/lib/sessions/use-cases";
import { overviewFromSessionDays, overviewWindow, type OverviewStats, type TopPr } from "./model";

export type { InProgressSession, OverviewStats, SessionPr, TopPr };

function serializeSession(s: sessions, routineName: string | null): InProgressSession {
  return { ...toCompletedSession(s), routineName };
}

export async function listInProgressSessions(
  db: PrismaClient,
  userId: string
): Promise<InProgressSession[]> {
  const rows = await db.sessions.findMany({
    where: { user_id: userId, completed_at: null },
    orderBy: { started_at: "desc" },
    include: { routines: { select: { name: true } } },
  });
  return rows.map(({ routines, ...session }) => serializeSession(session, routines?.name ?? null));
}

// `todayStr` (YYYY-MM-DD) is injectable (default: today in TIME_ZONE) so tests can pin it.
export async function getOverviewStats(
  db: PrismaClient,
  userId: string,
  todayStr: string = getTodayString()
): Promise<OverviewStats> {
  const window = overviewWindow(todayStr);
  const recentRows = await db.sessions.findMany({
    where: {
      user_id: userId,
      completed_at: { not: null },
      session_date: { gte: new Date(window.from), lte: new Date(window.to) },
    },
    orderBy: { session_date: "desc" },
    select: { id: true, session_date: true },
  });
  const { streakDays, sessionsThisWeek, weekSessionIds } = overviewFromSessionDays(
    recentRows.map((s) => ({ id: s.id, date: toDateOnlyString(s.session_date) })),
    todayStr
  );

  let volumeThisWeekKg = 0;
  if (weekSessionIds.length > 0) {
    const weekSets = await db.sets.findMany({
      where: {
        user_id: userId,
        is_warmup: false,
        session_exercises: { session_id: { in: weekSessionIds } },
      },
      select: { weight_kg: true, reps: true },
    });
    volumeThisWeekKg = weekSets.reduce((sum, s) => sum + Number(s.weight_kg) * s.reps, 0);
  }

  return { streakDays, sessionsThisWeek, volumeThisWeekKg };
}

// All-time top lifts from the live exercise_prs view (read via raw SQL — it's a view, not a
// Prisma model). Names are fetched in a second query.
export async function listTopPrs(
  db: PrismaClient,
  userId: string,
  limit = 6
): Promise<TopPr[]> {
  const prs = await db.$queryRaw<
    { exercise_id: string; pr_weight_kg: string | number; pr_reps: number }[]
  >(Prisma.sql`
    select exercise_id, pr_weight_kg, pr_reps from exercise_prs
    where user_id::text = ${userId}
    order by pr_weight_kg desc, pr_reps desc
    limit ${limit}`);

  const rows = prs.filter((row) => row.exercise_id !== null && row.pr_weight_kg !== null);
  if (rows.length === 0) return [];

  const exercises = await db.exercises.findMany({
    where: { id: { in: rows.map((r) => r.exercise_id) } },
    select: { id: true, name: true },
  });
  const nameById = new Map(exercises.map((e) => [e.id, e.name]));
  return rows
    .filter((row) => nameById.has(row.exercise_id))
    .map((row) => ({
      exerciseId: row.exercise_id,
      exerciseName: nameById.get(row.exercise_id)!,
      weightKg: Number(row.pr_weight_kg),
      reps: row.pr_reps,
    }));
}

// PRs set during the most recently finished session (see getSessionPrs for what counts).
export async function listPrsFromLastCompletedSession(
  db: PrismaClient,
  userId: string
): Promise<SessionPr[]> {
  const lastSession = await db.sessions.findFirst({
    where: { user_id: userId, completed_at: { not: null } },
    orderBy: { completed_at: "desc" },
    select: { id: true },
  });
  if (!lastSession) return [];
  return getSessionPrs(makeSessionDeps(db), userId, lastSession.id);
}
