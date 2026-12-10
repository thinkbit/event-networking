import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, CircleCheck, ShieldCheck } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { UnblockButton } from "@/components/safety/unblock-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getActiveAttendance } from "@/lib/attendee/attendance";
import { loadBlockedPeople } from "@/lib/attendee/blocks";

export const metadata: Metadata = { title: "Blocked people" };

const NOTICES: Record<string, string> = {
  blocked: "Blocked. You will not see each other in the directory, and neither of you can request meetings or send messages.",
  unblocked: "Unblocked. They can appear in your directory again.",
};

/** The attendee's own Blocked list for the current event, with an Unblock button for each person. */
export default async function BlockedPage({ searchParams }: PageProps<"/profile/blocked">) {
  const { active } = await getActiveAttendance();
  const { result } = await searchParams;
  const notice = typeof result === "string" ? NOTICES[result] : undefined;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/profile">
          <ArrowLeft aria-hidden="true" />
          Back to my profile
        </Link>
      </Button>

      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Blocked people</h1>
        <p className="text-sm text-muted-foreground">
          {active
            ? `People you blocked in ${active.event.name}. They are not told, and you can unblock them any time.`
            : "Blocking belongs to an event. Join an event to see your list."}
        </p>
      </div>

      {notice && (
        <p role="status" className="flex items-center gap-2 rounded-md border border-brand/30 bg-accent px-3 py-2 text-sm">
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-brand" />
          {notice}
        </p>
      )}

      {active ? <BlockedList eventId={active.event.id} /> : null}
    </div>
  );
}

async function BlockedList({ eventId }: { eventId: string }) {
  const people = await loadBlockedPeople(eventId);

  if (people.length === 0) {
    return (
      <EmptyState
        icon={ShieldCheck}
        title="You have not blocked anyone"
        description="If someone makes you uncomfortable, open their profile in the directory and choose Block."
        action={
          <Button asChild>
            <Link href="/directory">Browse people</Link>
          </Button>
        }
      />
    );
  }

  return (
    <Card>
      <CardContent>
        <ul aria-label="Blocked people" className="divide-y">
          {people.map((person) => (
            <li key={person.attendeeId} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{person.name}</p>
                {(person.jobTitle || person.company) && (
                  <p className="truncate text-xs text-muted-foreground">
                    {[person.jobTitle, person.company].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
              <UnblockButton eventId={eventId} attendeeId={person.attendeeId} name={person.name} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
