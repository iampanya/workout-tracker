// Composition root: wires each migrated domain's ports to its Prisma adapter. Server actions and
// pages take their dependencies from here (`deps.sessions`, `deps.routines`, `deps.exercises`,
// `deps.body`, `deps.dashboard`, `deps.insights`, `deps.profiles`, `deps.backup`), never from
// the adapters directly.

import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import { makeBackupDeps } from "@/lib/backup/prisma-adapter";
import { makeBodyDeps } from "@/lib/body/prisma-adapter";
import { makeDashboardDeps } from "@/lib/dashboard/prisma-adapter";
import { makeExerciseDeps } from "@/lib/exercises/prisma-adapter";
import { makeInsightsDeps } from "@/lib/insights/prisma-adapter";
import { makeProfileDeps } from "@/lib/profiles/prisma-adapter";
import { makeRoutineDeps } from "@/lib/routines/prisma-adapter";
import { makeSessionDeps } from "@/lib/sessions/prisma-adapter";

export function makeDeps(db: PrismaClient) {
  return {
    sessions: makeSessionDeps(db),
    routines: makeRoutineDeps(db),
    exercises: makeExerciseDeps(db),
    body: makeBodyDeps(db),
    dashboard: makeDashboardDeps(db),
    insights: makeInsightsDeps(db),
    profiles: makeProfileDeps(db),
    backup: makeBackupDeps(db),
  };
}

export const deps = makeDeps(prisma);
