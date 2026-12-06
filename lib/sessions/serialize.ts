import type { sessions } from "@prisma/client";
import { toDateOnlyString } from "@/lib/date";
import type { CompletedSession } from "./model";

// Maps a session row to the string-dated CompletedSession (lib/sessions/model.ts) the UI
// consumes. Adapter-side helper: it takes a Prisma row.
export type { CompletedSession };

export function toCompletedSession(s: sessions): CompletedSession {
  return {
    id: s.id,
    user_id: s.user_id,
    routine_id: s.routine_id,
    name: s.name,
    session_date: toDateOnlyString(s.session_date),
    started_at: s.started_at.toISOString(),
    completed_at: s.completed_at ? s.completed_at.toISOString() : null,
    notes: s.notes,
  };
}
