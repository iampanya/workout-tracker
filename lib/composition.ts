// Composition root: wires each migrated domain's ports to its Prisma adapter. Server actions and
// pages take their dependencies from here (`deps.sessions`, `deps.routines`, `deps.exercises`,
// `deps.body`), never from the adapters directly.
// Domains still on lib/<domain>/service.ts join as their phase of docs/refactor-plan.md lands.

import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import { makeBodyDeps } from "@/lib/body/prisma-adapter";
import { makeExerciseDeps } from "@/lib/exercises/prisma-adapter";
import { makeRoutineDeps } from "@/lib/routines/prisma-adapter";
import { makeSessionDeps } from "@/lib/sessions/prisma-adapter";

export function makeDeps(db: PrismaClient) {
  return {
    sessions: makeSessionDeps(db),
    routines: makeRoutineDeps(db),
    exercises: makeExerciseDeps(db),
    body: makeBodyDeps(db),
  };
}

export const deps = makeDeps(prisma);
