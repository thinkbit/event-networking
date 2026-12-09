import type { Metadata } from "next";
import Link from "next/link";
import { CalendarPlus } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ProfileTagsSection } from "@/components/interests/profile-tags-section";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { getAttendeeContext } from "@/lib/interests/context";

export const metadata: Metadata = { title: "My profile" };

export default async function Page() {
  const user = await requireUser();
  const context = await getAttendeeContext(user.id);

  if (!context) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">My profile</h1>
        <EmptyState
          icon={CalendarPlus}
          title="Join an event first"
          description="Your profile belongs to an event. Join one with its code, then come back to build your profile."
          action={
            <Button asChild variant="outline">
              <Link href="/">My events</Link>
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">My profile</h1>
        <p className="text-sm text-muted-foreground">
          Your profile for <span className="font-medium text-foreground">{context.eventName}</span>.
        </p>
      </div>
      {/* NET-02 adds the profile fields, photo and completeness meter above this section. */}
      <section aria-label="Interests and intents">
        <ProfileTagsSection eventId={context.eventId} attendeeId={context.attendeeId} />
      </section>
    </div>
  );
}
