import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ErrorBlock } from "@/components/error-block";
import { EventPicker } from "@/components/event-picker";
import { InterestsTabs } from "@/components/interests/interests-tabs";
import { TagManager } from "@/components/interests/tag-manager";
import { Page, PageHeader } from "@/components/page/page";
import { Button } from "@/components/ui/button";
import { requireOrganizer } from "@/lib/auth/session";
import { getManagedEventContext } from "@/lib/interests/context";
import { loadEventTags } from "@/lib/interests/tags";

export const metadata: Metadata = { title: "Tags & groups" };

export default async function InterestsPage({ searchParams }: PageProps<"/organize/interests">) {
  const user = await requireOrganizer();
  const { event } = await searchParams;
  const { events, eventId } = await getManagedEventContext(user.id, typeof event === "string" ? event : null);

  if (!eventId) {
    return (
      <Page>
        <PageHeader title="Tags & groups" />
        <EmptyState
          icon={CalendarDays}
          title="No events yet"
          description="Create an event first, then define the tags attendees pick from."
          action={
            <Button asChild variant="outline">
              <Link href="/organize/events">Go to events</Link>
            </Button>
          }
        />
      </Page>
    );
  }

  const current = events.find((e) => e.id === eventId);
  const { categories, error } = await loadEventTags(eventId);

  return (
    <Page>
      <PageHeader
        title="Tags & groups"
        description={
          <>
            Tag categories and tags for <span className="font-medium text-foreground">{current?.name}</span>. Names are
            unique within the event. Archived tags stay on existing profiles but cannot be picked again.
          </>
        }
        actions={<EventPicker events={events} selectedId={eventId} action="/organize/interests" />}
      />
      <InterestsTabs current="tags" eventId={eventId} />

      {error ? (
        <ErrorBlock
          title="Could not load tags"
          description="Something went wrong while loading this event's tags. Refresh the page to try again."
        />
      ) : (
        <TagManager eventId={eventId} categories={categories} />
      )}
    </Page>
  );
}
