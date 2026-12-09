import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { EventPicker } from "@/components/interests/event-picker";
import { TagManager } from "@/components/interests/tag-manager";
import { Button } from "@/components/ui/button";
import { requireOrganizer } from "@/lib/auth/session";
import { getManagedEventContext } from "@/lib/interests/context";
import { loadEventTags } from "@/lib/interests/tags";

export const metadata: Metadata = { title: "Tags & groups" };

export default async function Page({ searchParams }: PageProps<"/organize/interests">) {
  const user = await requireOrganizer();
  const { event } = await searchParams;
  const { events, eventId } = await getManagedEventContext(user.id, typeof event === "string" ? event : null);

  if (!eventId) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Tags & groups</h1>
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
      </div>
    );
  }

  const current = events.find((e) => e.id === eventId);
  const { categories, error } = await loadEventTags(eventId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Tags & groups</h1>
          <p className="text-sm text-muted-foreground">
            Tag categories and tags for <span className="font-medium text-foreground">{current?.name}</span>.
            Names are unique within the event. Archived tags stay on existing profiles but cannot be picked again.
          </p>
        </div>
        <EventPicker events={events} selectedId={eventId} action="/organize/interests" />
      </div>

      {error ? (
        <EmptyState
          icon={TriangleAlert}
          title="Could not load tags"
          description="Something went wrong while loading this event's tags. Refresh the page to try again."
        />
      ) : (
        <TagManager eventId={eventId} categories={categories} />
      )}
    </div>
  );
}
