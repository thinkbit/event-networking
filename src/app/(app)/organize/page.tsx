import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { CalendarX2, TriangleAlert } from "lucide-react";

import { DayTable } from "@/components/dashboard/day-table";
import { DayChart } from "@/components/dashboard/day-chart";
import { DayFilter } from "@/components/dashboard/dashboard-filters";
import { KpiGrid } from "@/components/dashboard/kpi-grid";
import { EmptyState } from "@/components/empty-state";
import { ScheduleEventPicker } from "@/components/schedule/event-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ACTIVE_EVENT_COOKIE, pickActiveEventId } from "@/lib/active-event";
import { requireOrganizer } from "@/lib/auth/session";
import { parseDashboardQuery } from "@/lib/dashboard/input";
import { fetchEventDashboard, listManagedEvents } from "@/lib/dashboard/queries";
import { formatDayLabel, resolveDay, selectFigures, type EventDashboard } from "@/lib/domain/dashboard";
import { meetingsHref } from "@/lib/domain/meetings";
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
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Organizer dashboard</h1>
        <EmptyState
          icon={CalendarX2}
          title="No events yet"
          description="Events of your organization appear here once they are created."
        />
      </div>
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

  const result = await fetchEventDashboard(supabase, event.id);
  if (!result.ok && result.forbidden) redirect("/forbidden");

  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Organizer dashboard</h1>
          <Button asChild variant="outline" size="sm">
            <Link href={meetingsHref(event.id)}>Meetings &amp; exports</Link>
          </Button>
        </div>
        <ScheduleEventPicker events={events} selectedId={event.id} action="/organize" />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-lg font-medium">{event.name}</h2>
          <Badge variant="outline" className="capitalize">
            {event.status}
          </Badge>
          <p className="text-sm text-muted-foreground">
            {event.startsOn === event.endsOn
              ? formatDayLabel(event.startsOn)
              : `${formatDayLabel(event.startsOn)} – ${formatDayLabel(event.endsOn)}`}
          </p>
        </div>
      </header>

      {result.ok ? (
        <DashboardBody eventId={event.id} dashboard={result.dashboard} requestedDay={query.day} />
      ) : (
        <EmptyState icon={TriangleAlert} title="Could not load the figures" description={result.message} />
      )}
    </div>
  );
}

function DashboardBody({
  eventId,
  dashboard,
  requestedDay,
}: {
  eventId: string;
  dashboard: EventDashboard;
  requestedDay: string | null;
}) {
  const dayOptions = dashboard.days.map((d) => d.day).filter((d): d is string => d !== null);
  const selectedDay = resolveDay(requestedDay, dayOptions);
  const figures = selectFigures(dashboard, selectedDay);

  return (
    <>
      <section aria-labelledby="figures-heading" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 id="figures-heading" className="text-base font-semibold">
            {selectedDay ? formatDayLabel(selectedDay) : "All days"}
          </h2>
          <DayFilter eventId={eventId} days={dayOptions} selectedDay={selectedDay} />
        </div>
        <KpiGrid figures={figures} />
      </section>

      <section aria-labelledby="by-day-heading" className="space-y-3">
        <h2 id="by-day-heading" className="text-base font-semibold">
          By day
        </h2>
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
      </section>
    </>
  );
}
