import type { Metadata } from "next";
import Link from "next/link";
import { CalendarPlus, CalendarX2, Gauge, Handshake, SearchX } from "lucide-react";
import { redirect } from "next/navigation";

import { EmptyState } from "@/components/empty-state";
import { ErrorBlock } from "@/components/error-block";
import { EventPicker } from "@/components/event-picker";
import { ExportPanel } from "@/components/meetings/export-panel";
import { MeetingsFilters } from "@/components/meetings/meetings-filters";
import { MeetingsPagination } from "@/components/meetings/meetings-pagination";
import { MeetingsTable } from "@/components/meetings/meetings-table";
import { Page, PageHeader } from "@/components/page/page";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { ACTIONS } from "@/config/copy";
import { requireOrganizer } from "@/lib/auth/session";
import { eventDays, hasActiveFilters, meetingsHref, parseMeetingsQuery } from "@/lib/domain/meetings";
import { resolveOrganizerEvent } from "@/lib/meetings/event";
import { loadFilterOptions, loadMeetings } from "@/lib/meetings/queries";

export const metadata: Metadata = { title: "Meetings" };

// Per-user, per-request data: never cache across users.
export const dynamic = "force-dynamic";

const NO_OPTIONS = { locations: [], groups: [] };

/**
 * NET-08-2 organizer meetings table: filters by day, status, location and attendee group, marking
 * meetings held / no-show, and CSV exports. The layout and proxy require an org role; the event is
 * limited to the caller's own organizations and every figure comes from a database RPC that checks
 * networking.can_manage_event() again.
 */
export default async function MeetingsPage({ searchParams }: PageProps<"/organize/meetings">) {
  await requireOrganizer();
  const { eventId: requestedEvent, filters } = parseMeetingsQuery(await searchParams);
  const resolved = await resolveOrganizerEvent(requestedEvent);

  if (resolved.kind === "none") {
    return (
      <Page>
        <PageHeader title="Meetings" />
        <EmptyState
          icon={CalendarX2}
          title="No events yet"
          description="Create an event first. Its meetings, no-shows and exports appear here."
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
  const [list, filterOptions] = await Promise.all([loadMeetings(event.id, filters), loadFilterOptions(event.id)]);
  if (!list.ok && list.forbidden) redirect("/forbidden");

  const days = eventDays(event.startsOn, event.endsOn);
  const options = filterOptions.ok ? filterOptions.options : NO_OPTIONS;
  const filtered = hasActiveFilters(filters);

  return (
    <Page>
      <PageHeader
        title="Meetings"
        description={
          <>
            Meetings at <span className="font-medium text-foreground">{event.name}</span>. Times are shown in{" "}
            {event.timeZone}.
          </>
        }
        actions={
          <>
            <EventPicker events={events} selectedId={event.id} action="/organize/meetings" />
            <Button asChild variant="outline">
              <Link href={`/organize/meetings/limits?event=${event.id}`}>
                <Gauge aria-hidden="true" />
                Request limits
              </Link>
            </Button>
            <Button asChild>
              <Link href={`/organize/meetings/book?event=${event.id}`}>
                <CalendarPlus aria-hidden="true" />
                Book a meeting
              </Link>
            </Button>
          </>
        }
      />

      <MeetingsFilters eventId={event.id} days={days} options={options} filters={filters} />
      {!filterOptions.ok && (
        <Notice variant="error">
          The location and group lists could not be loaded, so those two filters are empty for now. Refresh to try
          again.
        </Notice>
      )}

      {!list.ok ? (
        <ErrorBlock
          title="Could not load the meetings"
          description={list.message}
          action={
            <Button asChild variant="outline">
              <Link href={meetingsHref(event.id, filters)}>{ACTIONS.tryAgain}</Link>
            </Button>
          }
        />
      ) : list.rows.length === 0 && filters.page > 1 ? (
        <EmptyState
          icon={SearchX}
          title="No meetings on this page"
          description="There are fewer meetings than that."
          action={
            <Button asChild variant="outline">
              <Link href={meetingsHref(event.id, { ...filters, page: 1 })}>Back to the first page</Link>
            </Button>
          }
        />
      ) : list.rows.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={SearchX}
            title="No meetings match these filters"
            description="Try another day, status, location or group."
            action={
              <Button asChild variant="outline">
                <Link href={meetingsHref(event.id)}>{ACTIONS.clearFilters}</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={Handshake}
            title="No meetings yet"
            description="Meetings appear here once attendees accept requests or organizers book them."
          />
        )
      ) : (
        <div className="space-y-3">
          <MeetingsTable rows={list.rows} timeZone={event.timeZone} />
          <MeetingsPagination eventId={event.id} filters={filters} total={list.total} />
        </div>
      )}

      <ExportPanel eventId={event.id} timeZone={event.timeZone} canExport={role === "owner" || role === "admin"} />
    </Page>
  );
}
