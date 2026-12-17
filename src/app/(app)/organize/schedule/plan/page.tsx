import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, CalendarDays } from "lucide-react";
import { redirect } from "next/navigation";

import { EmptyState } from "@/components/empty-state";
import { ErrorBlock } from "@/components/error-block";
import { EventPicker } from "@/components/event-picker";
import { Page, PageHeader } from "@/components/page/page";
import { PlanDayLinks, TablePlanTable } from "@/components/schedule/table-plan";
import { PrintButton } from "@/components/schedule/print-button";
import { Button } from "@/components/ui/button";
import { requireOrganizer } from "@/lib/auth/session";
import { eventDays, formatDayLabel } from "@/lib/domain/schedule";
import { buildTablePlan, pickPlanDay, tablePlanHref, tablePlanQuery } from "@/lib/domain/table-plan";
import { getManagedEvents } from "@/lib/schedule/data";
import { loadTablePlan } from "@/lib/schedule/table-plan";

export const metadata: Metadata = { title: "Table plan" };

// Per-user, per-request data: never cache across users.
export const dynamic = "force-dynamic";

const BREADCRUMBS = [{ label: "Slots & locations", href: "/organize/schedule" }, { label: "Table plan" }];

/** A4 portrait with small margins; only used when printing this page. */
const PRINT_PAGE_CSS = "@page { size: A4 portrait; margin: 12mm; }";

/**
 * NET-05-5 printable table plan: for one event day, every slot with each location and its meeting
 * (names and companies only, never emails). Organizers only (layout, proxy, requireOrganizer); the
 * event is limited to the caller's organizations and every read goes through RLS or
 * event_meetings(), which checks can_manage_event() again.
 */
export default async function TablePlanPage({ searchParams }: PageProps<"/organize/schedule/plan">) {
  const user = await requireOrganizer();
  const query = tablePlanQuery.parse(await searchParams);
  const { events, eventId } = await getManagedEvents(user.id, query.event);
  const event = events.find((e) => e.id === eventId);

  if (!event) {
    return (
      <Page>
        <PageHeader title="Table plan" breadcrumbs={BREADCRUMBS} />
        <EmptyState
          icon={CalendarDays}
          title="No events yet"
          description="Create an event first, then set its meeting windows and tables."
          action={
            <Button asChild variant="outline">
              <Link href="/organize/events">Go to events</Link>
            </Button>
          }
        />
      </Page>
    );
  }

  const days = eventDays(event.startsOn, event.endsOn);
  const data = await loadTablePlan(event.id, (daysWithSlots) => pickPlanDay(query.day, days, daysWithSlots));
  if (!data.ok && data.forbidden) redirect("/forbidden");
  const day = data.ok ? data.day : null;
  const plan =
    data.ok && day
      ? buildTablePlan(data.slots, data.locations, data.meetings, {
          timeZone: event.timeZone,
          includeFree: query.free === "show",
        })
      : null;
  const dayLabel = day ? formatDayLabel(day) : "";

  return (
    <Page className="print:space-y-3">
      <style>{`@media print { ${PRINT_PAGE_CSS} }`}</style>
      <PageHeader
        title="Table plan"
        breadcrumbs={BREADCRUMBS}
        description={
          <>
            <span className="font-medium text-foreground">{event.name}</span>
            {day && <>, {dayLabel}</>}. Every slot with its tables and meetings; times in {event.timeZone}.
          </>
        }
        actions={
          <div className="flex flex-wrap items-end gap-2 print:hidden">
            <EventPicker events={events} selectedId={event.id} action="/organize/schedule/plan" />
            {day && (
              <Button asChild variant="outline">
                <Link href={tablePlanHref(event.id, day, query.free === "show" ? "hide" : "show")}>
                  {query.free === "show" ? "Hide free tables" : "Show free tables"}
                </Link>
              </Button>
            )}
            {plan && plan.rows.length > 0 && <PrintButton label="Print table plan" />}
          </div>
        }
      />

      {!data.ok ? (
        <ErrorBlock
          title="Could not load the table plan"
          description="Something went wrong while loading this day's slots and meetings. Refresh the page to try again."
        />
      ) : (
        <>
          {day && <PlanDayLinks eventId={event.id} days={days} current={day} free={query.free} />}
          {!plan || plan.rows.length === 0 ? (
            <EmptyState
              icon={CalendarClock}
              title="No meeting slots on this day"
              description="Add a meeting window for this day first; the plan lists its slots, tables and meetings."
              action={
                <Button asChild variant="outline">
                  <Link href={`/organize/schedule?event=${event.id}`}>Go to slots & locations</Link>
                </Button>
              }
            />
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {plan.rows.length} {plan.rows.length === 1 ? "slot" : "slots"} · {plan.meetingCount}{" "}
                {plan.meetingCount === 1 ? "meeting" : "meetings"} · {plan.locationCount} active{" "}
                {plan.locationCount === 1 ? "location" : "locations"}
                {query.free === "hide" && " · free tables hidden"}
              </p>
              <TablePlanTable rows={plan.rows} caption={`Table plan for ${event.name}, ${dayLabel}`} />
            </>
          )}
        </>
      )}
    </Page>
  );
}
