import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, CalendarRange } from "lucide-react";

import { DaySummary, DayTabs, DayView } from "@/components/availability/day-view";
import { EmptyState } from "@/components/empty-state";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { Button } from "@/components/ui/button";
import { getActiveAttendance, type Attendance } from "@/lib/attendee/attendance";
import { buildAvailabilityDays, pickAvailabilityDay } from "@/lib/domain/availability";
import { loadMyAvailability } from "@/lib/meetings/availability";

export const metadata: Metadata = { title: "Availability" };

/**
 * The attendee's availability for the current event (NET-05-2): a day view of every meeting slot as
 * Open, Blocked or Meeting, with Block / Make available on the slots that have not started. Other
 * attendees only see that a blocked slot is not free (attendee_busy_slots), never why.
 */
export default async function AvailabilityPage({ searchParams }: PageProps<"/availability">) {
  const { active } = await getActiveAttendance();
  const { day } = await searchParams;

  return (
    <Page width="narrow">
      <PageHeader
        title="Availability"
        description={
          active
            ? `Block the times at ${active.event.name} when you cannot meet. Nobody can request a blocked time, and others only see that you are not free, never why. Times are in the event's time zone.`
            : "Your availability belongs to an event. Join an event to set the times you can meet."
        }
      />

      {active ? (
        <Availability active={active} requestedDay={day} />
      ) : (
        <EmptyState
          icon={CalendarRange}
          title="No event yet"
          description="Join an event with its code, then come back here to block the times you cannot meet."
          action={
            <Button asChild>
              <Link href="/">My events</Link>
            </Button>
          }
        />
      )}
    </Page>
  );
}

async function Availability({ active, requestedDay }: { active: Attendance; requestedDay: unknown }) {
  const { slots, blockedIds, busyIds } = await loadMyAvailability(active.event.id, active.attendeeId);
  const now = new Date();
  const timeZone = active.event.timeZone;
  const days = buildAvailabilityDays(slots, { blockedIds, busyIds, now, timeZone });
  const current = pickAvailabilityDay(days, requestedDay, now, timeZone);
  const shown = days.find((d) => d.day === current);

  if (!shown) {
    return (
      <EmptyState
        icon={CalendarClock}
        title="No meeting times yet"
        description="The organizer has not set the meeting times for this event. Check back later to block the times you cannot meet."
      />
    );
  }

  return (
    <div className="space-y-4">
      <DayTabs days={days} current={shown.day} />
      <Section
        variant="plain"
        id="availability-day-heading"
        title={shown.label}
        description={<DaySummary day={shown} />}
      >
        <DayView day={shown} />
      </Section>
    </div>
  );
}
