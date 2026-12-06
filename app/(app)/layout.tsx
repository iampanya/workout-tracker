import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/session";
import { deps } from "@/lib/composition";
import { getInProgressSessions } from "@/lib/dashboard/current";
import { getProfile } from "@/lib/profiles/use-cases";
import { BottomNav } from "./BottomNav";
import { TopBar } from "./TopBar";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthUser();

  if (!user) {
    redirect("/login");
  }

  const [profile, inProgress] = await Promise.all([
    getProfile(deps.profiles, user.id),
    getInProgressSessions(),
  ]);

  return (
    <div className="min-h-screen pb-24 lg:pb-8">
      <TopBar
        username={profile.username}
        email={user.email ?? ""}
        resumeSessionId={inProgress[0]?.id ?? null}
      />
      <main className="mx-auto w-full max-w-5xl px-4 py-6 lg:px-6">{children}</main>
      <BottomNav resumeSessionId={inProgress[0]?.id ?? null} />
    </div>
  );
}
