import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { CalendarX2 } from "lucide-react";

import { DayTable } from "@/components/dashboard/day-table";
import { DayChart } from "@/components/dashboard/day-chart";
import { DayFilter } from "@/components/dashboard/dashboard-filters";
import { KpiGrid } from "@/components/dashboard/kpi-grid";
import { OutcomeSummaryView } from "@/components/dashboard/outcome-summary";
import { EmptyState } from "@/components/empty-state";
import { ErrorBlock } from "@/components/error-block";
import { EventPicker } from "@/components/event-picker";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ACTIVE_EVENT_COOKIE, pickActiveEventId } from "@/lib/active-event";
import { requireOrganizer } from "@/lib/auth/session";
import { parseDashboardQuery } from "@/lib/dashboard/input";
import { fetchEventDashboard, listManagedEvents } from "@/lib/dashboard/queries";
import { formatDayLabel, resolveDay, selectFigures, type EventDashboard } from "@/lib/domain/dashboard";
import { meetingsHref } from "@/lib/domain/meetings";
import { fetchOutcomeSummary, type OutcomeSummaryResult } from "@/lib/meetings/feedback";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Organizer dashboard" };

// Per-user, per-request data: never cache across users.
export const dynamic = "force-dynamic";

/**
 * NET-08-1 organizer dashboard. Access: the layout and proxy require an org role; here the event is
 * limited to events of the user's own organizations, and the figures come from
 * networking.event_dashboard(), which re-checks networking.can_manage_event() (RLS is the real check).
 */
export default async function OrganizerDashboardPage({ searchParams }: PageProps<"/organize">) {
  const user = await requireOrganizer();
  const query = parseDashboardQuery(await searchParams);

  const supabase = await createClient();
  const events = await listManagedEvents(supabase, user.id);

  if (events.length === 0) {
    return (
      <Page>
        <PageHeader title="Organizer dashboard" />
        <EmptyState
          icon={CalendarX2}
          title="No events yet"
          description="Events of your organization appear here once they are created."
        />
      </Page>
    );
  }

  // An explicit ?event= for an event the user does not manage is a 403, never a silent fallback.
  if (query.eventId && !events.some((event) => event.id === query.eventId)) redirect("/forbidden");

  const cookieEvent = (await cookies()).get(ACTIVE_EVENT_COOKIE)?.value;
  const eventId =
    query.eventId ??
    pickActiveEventId(
      cookieEvent,
      events.map((event) => ({ id: event.id, startsOn: event.startsOn, status: event.status })),
    );
  const event = events.find((candidate) => candidate.id === eventId) ?? events[0];

  const [result, outcomes] = await Promise.all([fetchEventDashboard(supabase, event.id), fetchOutcomeSummary(event.id)]);
  if (!result.ok && result.forbidden) redirect("/forbidden");

  return (
    <Page>
      <PageHeader
        title="Organizer dashboard"
        description={
          <>
            <h2 className="inline text-base font-medium text-foreground">{event.name}</h2> ·{" "}
            {event.startsOn === event.endsOn
              ? formatDayLabel(event.startsOn)
              : `${formatDayLabel(event.startsOn)} – ${formatDayLabel(event.endsOn)}`}
          </>
        }
        badges={
          <Badge variant="outline" className="capitalize">
            {event.status}
          </Badge>
        }
        actions={
          <>
            <EventPicker events={events} selectedId={event.id} action="/organize" />
            <Button asChild variant="outline">
              <Link href={meetingsHref(event.id)}>Meetings &amp; exports</Link>
            </Button>
          </>
        }
      />

      {result.ok ? (
        <DashboardBody eventId={event.id} dashboard={result.dashboard} requestedDay={query.day} outcomes={outcomes} />
      ) : (
        <ErrorBlock title="Could not load the figures" description={result.message} />
      )}
    </Page>
  );
}

function DashboardBody({
  eventId,
  dashboard,
  requestedDay,
  outcomes,
}: {
  eventId: string;
  dashboard: EventDashboard;
  requestedDay: string | null;
  outcomes: OutcomeSummaryResult;
}) {
  const dayOptions = dashboard.days.map((d) => d.day).filter((d): d is string => d !== null);
  const selectedDay = resolveDay(requestedDay, dayOptions);
  const figures = selectFigures(dashboard, selectedDay);

  return (
    <>
      <Section
        variant="plain"
        id="figures-heading"
        title={selectedDay ? formatDayLabel(selectedDay) : "All days"}
        actions={<DayFilter eventId={eventId} days={dayOptions} selectedDay={selectedDay} />}
      >
        <KpiGrid figures={figures} />
      </Section>

      <Section variant="plain" id="by-day-heading" title="By day">
        <DayChart days={dashboard.days} />
        <DayTable total={dashboard.total} days={dashboard.days} selectedDay={selectedDay} />
        <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
          <li>Requests and meetings are counted on the day of the meeting slot, in the event time zone.</li>
          <li>Attendees joined counts everyone who joined by the end of that day.</li>
          <li>
            Profiles completed is the share of those attendees whose profile is complete today (name, job
            title, company, bio, photo, link, an interest, an offer or look-for).
          </li>
          <li>Acceptance rate = accepted requests ÷ requests sent. Booked meetings exclude cancelled ones.</li>
        </ul>
      </Section>

      <Section
        variant="plain"
        id="outcomes-heading"
        title="Meeting outcomes and feedback"
        description="All days. Held and no-show meetings, and how attendees rated their meetings, as totals."
      >
        {outcomes.ok ? (
          <OutcomeSummaryView summary={outcomes.summary} />
        ) : (
          <ErrorBlock title="Could not load the meeting outcomes" description={outcomes.message} />
        )}
      </Section>
    </>
  );
}
