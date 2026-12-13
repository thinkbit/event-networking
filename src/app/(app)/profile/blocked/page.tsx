import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ItemList, ItemRow } from "@/components/item-list";
import { Page, PageHeader } from "@/components/page/page";
import { UnblockButton } from "@/components/safety/unblock-button";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { getActiveAttendance } from "@/lib/attendee/attendance";
import { loadBlockedPeople } from "@/lib/attendee/blocks";
import { noticeFor } from "@/lib/domain/meeting-requests";

export const metadata: Metadata = { title: "Blocked people" };

const NOTICES: Record<string, string> = {
  blocked: "Blocked. You will not see each other in the directory, and neither of you can request meetings or send messages.",
  unblocked: "Unblocked. They can appear in your directory again.",
};

/** The attendee's own Blocked list for the current event, with an Unblock button for each person. */
export default async function BlockedPage({ searchParams }: PageProps<"/profile/blocked">) {
  const { active } = await getActiveAttendance();
  const { result } = await searchParams;
  const notice = noticeFor(NOTICES, result);

  return (
    <Page width="narrow">
      <PageHeader
        breadcrumbs={[{ label: "My profile", href: "/profile" }, { label: "Blocked people" }]}
        title="Blocked people"
        description={
          active
            ? `People you blocked in ${active.event.name}. They are not told, and you can unblock them any time.`
            : "Blocking belongs to an event. Join an event to see your list."
        }
      />

      {notice && <Notice variant="success">{notice}</Notice>}

      {active ? <BlockedList eventId={active.event.id} /> : null}
    </Page>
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
    <ItemList label="Blocked people">
      {people.map((person) => (
        <ItemRow key={person.attendeeId} className="flex-row items-center">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{person.name}</p>
            {(person.jobTitle || person.company) && (
              <p className="truncate text-xs text-muted-foreground">
                {[person.jobTitle, person.company].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
          <UnblockButton eventId={eventId} attendeeId={person.attendeeId} name={person.name} />
        </ItemRow>
      ))}
    </ItemList>
  );
}
