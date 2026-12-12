import Link from "next/link";
import { CalendarClock } from "lucide-react";

import { CancelMeetingDialog } from "@/components/agenda/cancel-meeting-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AgendaDay } from "@/lib/domain/agenda";
import { BOOKED_BY_ORGANIZER } from "@/lib/domain/organizer-booking";

/**
 * Scheduled meetings by day. Each card leads with the start time and the table in large type
 * ("9:15 AM · Table 4", NET-06-4), readable at a glance on a phone held at arm's length while
 * walking between tables; then the end time, the other person, and Cancel / Propose new time
 * (44 px tall on a phone).
 */
export function AgendaList({ days }: { days: AgendaDay[] }) {
  return (
    <div className="space-y-8">
      {days.map((day) => (
        <section key={day.day} aria-labelledby={`day-${day.day}`} className="space-y-3">
          <h2 id={`day-${day.day}`} className="text-lg font-semibold">
            {day.label}
          </h2>
          <ul aria-label={`Meetings on ${day.label}`} className="space-y-3">
            {day.meetings.map((meeting) => (
              <li key={meeting.id} className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
                <div className="min-w-0 space-y-1.5">
                  <p
                    data-slot="agenda-headline"
                    className="text-2xl leading-tight font-semibold tracking-tight break-words tabular-nums sm:text-3xl"
                  >
                    {meeting.glanceLabel}
                  </p>
                  <p className="text-sm text-muted-foreground tabular-nums">
                    <time dateTime={meeting.startsAt}>{meeting.timeLabel}</time> · {meeting.minutes} min
                  </p>
                  <p className="text-base break-words">
                    With{" "}
                    <Link
                      href={`/directory/${meeting.otherId}`}
                      className="rounded-sm font-medium underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    >
                      {meeting.otherName}
                    </Link>
                  </p>
                  {meeting.bookedByOrganizer && <Badge variant="secondary">{BOOKED_BY_ORGANIZER}</Badge>}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                  <Button asChild variant="outline" size="sm" className="h-11 sm:h-8">
                    <Link
                      href={`/agenda/${meeting.id}/reschedule`}
                      aria-label={`Propose new time for the meeting with ${meeting.otherName}`}
                    >
                      <CalendarClock aria-hidden="true" />
                      Propose new time
                    </Link>
                  </Button>
                  <CancelMeetingDialog
                    meetingId={meeting.id}
                    name={meeting.otherName}
                    when={`${day.label}, ${meeting.timeLabel} at ${meeting.locationName}`}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
