import type { Metadata } from "next";
import Link from "next/link";
import { CalendarX2, Clock3 } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { EventPicker } from "@/components/event-picker";
import { BookMeetingForm } from "@/components/meetings/book-meeting-form";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { requireOrganizer } from "@/lib/auth/session";
import { resolveOrganizerEvent } from "@/lib/meetings/event";
import { loadBookingData } from "@/lib/meetings/booking";

export const metadata: Metadata = { title: "Book a meeting" };

// Per-user, per-request data: never cache across users.
export const dynamic = "force-dynamic";

/**
 * NET-06-5: an organizer books a meeting for two attendees in a slot. The layout and proxy require an
 * org role (any role may book); organizer_book_meeting() re-checks the role, both attendees, blocks,
 * double-booking and tables, and writes the audit row. Group rules do not apply: the organizer decides
 * who should meet.
 */
export default async function BookMeetingPage({ searchParams }: PageProps<"/organize/meetings/book">) {
  await requireOrganizer();
  const { event: requested } = await searchParams;
  const resolved = await resolveOrganizerEvent(typeof requested === "string" ? requested : null);

  if (resolved.kind === "none") {
    return (
      <Page>
        <PageHeader title="Book a meeting" breadcrumbs={[{ label: "Meetings", href: "/organize/meetings" }, { label: "Book a meeting" }]} />
        <EmptyState
          icon={CalendarX2}
          title="No events yet"
          description="Create an event first, then book meetings between its attendees."
          action={
            <Button asChild variant="outline">
              <Link href="/organize/events">Go to events</Link>
            </Button>
          }
        />
      </Page>
    );
  }

  const { events, event } = resolved;
  const data = await loadBookingData(event.id, event.timeZone);

  return (
    <Page>
      <PageHeader
        title="Book a meeting"
        breadcrumbs={[{ label: "Meetings", href: `/organize/meetings?event=${event.id}` }, { label: "Book a meeting" }]}
        description={
          <>
            Book a 1:1 meeting between two attendees of <span className="font-medium text-foreground">{event.name}</span>. Times are shown in{" "}
            {event.timeZone}.
          </>
        }
        actions={<EventPicker events={events} selectedId={event.id} action="/organize/meetings/book" />}
      />

      {event.status !== "open" && (
        <Notice variant="warning" title="This event is not open">
          Meetings can only be booked while the event is open.
        </Notice>
      )}

      {data.days.length === 0 ? (
        <EmptyState
          icon={Clock3}
          title="No upcoming time slots"
          description="Add meeting windows and generate slots first, or all slots are over."
          action={
            <Button asChild variant="outline">
              <Link href="/organize/schedule">Go to schedule</Link>
            </Button>
          }
        />
      ) : data.people.length < 2 ? (
        <EmptyState
          icon={CalendarX2}
          title="Not enough attendees yet"
          description="A meeting needs two attendees who have joined this event."
        />
      ) : (
        <Section
          title="Meeting details"
          description="Both attendees get an email and see the meeting in their agenda marked “Booked by organizer”. Pending requests they have for that slot expire."
        >
          <BookMeetingForm eventId={event.id} people={data.people} peopleTruncated={data.peopleTruncated} days={data.days} />
        </Section>
      )}
    </Page>
  );
}
