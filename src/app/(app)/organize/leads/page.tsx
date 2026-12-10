import type { Metadata } from "next";
import Link from "next/link";
import { CalendarX2, Contact, TriangleAlert } from "lucide-react";
import { redirect } from "next/navigation";

import { EmptyState } from "@/components/empty-state";
import { SponsorTable } from "@/components/leads/sponsor-table";
import { ScheduleEventPicker } from "@/components/schedule/event-picker";
import { Button } from "@/components/ui/button";
import { requireOrganizer } from "@/lib/auth/session";
import { parseLeadsQuery } from "@/lib/domain/leads";
import { resolveOrganizerEvent } from "@/lib/meetings/event";
import { loadSponsorSummaries } from "@/lib/leads/queries";

export const metadata: Metadata = { title: "Sponsor leads" };

// Per-user, per-request data: never cache across users.
export const dynamic = "force-dynamic";

/**
 * NET-08-5 sponsor lead reports: every sponsor and exhibitor of the event with how many people they
 * scanned or met. The layout and proxy require an org role; the event is limited to the caller's own
 * organizations and the list comes from a database RPC that checks networking.can_manage_event() again.
 */
export default async function SponsorLeadsPage({ searchParams }: PageProps<"/organize/leads">) {
  await requireOrganizer();
  const { eventId: requestedEvent } = parseLeadsQuery(await searchParams);
  const resolved = await resolveOrganizerEvent(requestedEvent);

  if (resolved.kind === "none") {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Sponsor leads</h1>
        <EmptyState
          icon={CalendarX2}
          title="No events yet"
          description="Create an event first. Its sponsors and their leads appear here."
          action={
            <Button asChild variant="outline">
              <Link href="/organize/events">Go to events</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const { events, event } = resolved;
  const list = await loadSponsorSummaries(event.id);
  if (!list.ok && list.forbidden) redirect("/forbidden");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Sponsor leads</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            The people each sponsor or exhibitor of <span className="font-medium text-foreground">{event.name}</span>{" "}
            scanned or met in a meeting that was held. A contact note appears in a report only when the sponsor chose
            to share it, and email addresses are never included.
          </p>
        </div>
        <ScheduleEventPicker events={events} selectedId={event.id} action="/organize/leads" />
      </div>

      {!list.ok ? (
        <EmptyState
          icon={TriangleAlert}
          title="Could not load the sponsors"
          description={list.message}
          action={
            <Button asChild variant="outline">
              <Link href={`/organize/leads?event=${event.id}`}>Try again</Link>
            </Button>
          }
        />
      ) : list.sponsors.length === 0 ? (
        <EmptyState
          icon={Contact}
          title="No sponsors or exhibitors yet"
          description="Attendees in an attendee group named Sponsor or Exhibitor get a lead report. Put an attendee in such a group and it appears here."
        />
      ) : (
        <SponsorTable eventId={event.id} sponsors={list.sponsors} />
      )}
    </div>
  );
}
