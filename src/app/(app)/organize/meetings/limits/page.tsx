import type { Metadata } from "next";
import Link from "next/link";
import { CalendarX2 } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ErrorBlock } from "@/components/error-block";
import { EventPicker } from "@/components/event-picker";
import { RequestLimitsForm } from "@/components/meetings/request-limits-form";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { Button } from "@/components/ui/button";
import { requireOrganizer } from "@/lib/auth/session";
import { describeLimits } from "@/lib/domain/request-limits";
import { resolveOrganizerEvent } from "@/lib/meetings/event";
import { loadRequestLimits } from "@/lib/meetings/limits";

export const metadata: Metadata = { title: "Request limits" };

// Per-user, per-request data: never cache across users.
export const dynamic = "force-dynamic";

/**
 * NET-06-5: how many meeting requests one attendee may send per day and have waiting at once. The
 * layout and proxy require an org role; owners and admins edit, staff read. The database enforces
 * the numbers on every request, whatever sends it.
 */
export default async function RequestLimitsPage({ searchParams }: PageProps<"/organize/meetings/limits">) {
  await requireOrganizer();
  const { event: requested } = await searchParams;
  const resolved = await resolveOrganizerEvent(typeof requested === "string" ? requested : null);

  if (resolved.kind === "none") {
    return (
      <Page>
        <PageHeader title="Request limits" breadcrumbs={[{ label: "Meetings", href: "/organize/meetings" }, { label: "Request limits" }]} />
        <EmptyState
          icon={CalendarX2}
          title="No events yet"
          description="Create an event first, then decide how many meeting requests each attendee may send."
          action={
            <Button asChild variant="outline">
              <Link href="/organize/events">Go to events</Link>
            </Button>
          }
        />
      </Page>
    );
  }

  const { events, event, role } = resolved;
  const limits = await loadRequestLimits(event.id);

  return (
    <Page>
      <PageHeader
        title="Request limits"
        breadcrumbs={[{ label: "Meetings", href: `/organize/meetings?event=${event.id}` }, { label: "Request limits" }]}
        description={
          <>
            How many meeting requests each attendee of <span className="font-medium text-foreground">{event.name}</span> may send.
          </>
        }
        actions={<EventPicker events={events} selectedId={event.id} action="/organize/meetings/limits" />}
      />

      {!limits ? (
        <ErrorBlock
          title="Could not load the request limits"
          description="Something went wrong while loading this event's limits. Refresh the page to try again."
        />
      ) : (
        <Section
          title="Limits per attendee"
          description={`${describeLimits(limits)} An attendee who goes over a limit sees a message that names it; the database refuses the request.`}
        >
          {/* key: a saved change or another event starts the form from the stored values. */}
          <RequestLimitsForm
            key={`${event.id}-${limits.maxRequestsPerDay}-${limits.maxPendingRequests}`}
            eventId={event.id}
            limits={limits}
            canEdit={role === "owner" || role === "admin"}
          />
        </Section>
      )}
    </Page>
  );
}
