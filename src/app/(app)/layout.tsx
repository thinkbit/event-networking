import { AppShell } from "@/components/app-shell/app-shell";
import { getActiveAttendance } from "@/lib/attendee/attendance";
import { requireUser } from "@/lib/auth/session";

// Every page in the (app) group requires a signed-in user.
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  // Avatars are drawn from the attendee id (the only id every attendee screen may see), so the
  // header uses the same one for the current event.
  const { active } = await getActiveAttendance();
  return (
    <AppShell user={user} avatarSeed={active?.attendeeId ?? user.id}>
      {children}
    </AppShell>
  );
}
