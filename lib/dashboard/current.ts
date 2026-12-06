import { cache } from "react";
import { deps } from "@/lib/composition";
import { getAuthUser } from "@/lib/session";
import type { InProgressSession } from "@/lib/sessions/model";
import { listInProgressSessions } from "@/lib/sessions/use-cases";

// Request-scoped, deduplicated accessor for the in-progress list (layout resume link + dashboard
// page share one query per render). Resolves identity itself, so it stays out of the use cases —
// they must not import the auth (next-auth) module, which would break their unit tests.
export const getInProgressSessions = cache(async (): Promise<InProgressSession[]> => {
  const user = await getAuthUser();
  if (!user) return [];
  return listInProgressSessions(deps.sessions, user.id);
});
