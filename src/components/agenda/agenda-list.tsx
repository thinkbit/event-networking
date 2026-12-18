import Link from "next/link";
import { CalendarClock, CalendarDays, Clock, Handshake } from "lucide-react";

import { CancelMeetingDialog } from "@/components/agenda/cancel-meeting-dialog";
import { IconChip } from "@/components/brand/icon-chip";
import { PersonAvatar } from "@/components/brand/person-avatar";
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
          <h2 id={`day-${day.day}`} className="flex items-center gap-2.5 text-lg font-bold">
            <IconChip icon={CalendarDays} tone="blue" size="sm" />
            {day.label}
          </h2>
          <ul aria-label={`Meetings on ${day.label}`} className="space-y-3">
            {day.meetings.map((meeting) => (
              <li key={meeting.id} className="space-y-4 rounded-xl border border-l-4 border-l-brand bg-card p-4 sm:p-5">
                <div className="flex min-w-0 items-start gap-3.5">
                <IconChip icon={Handshake} tone="green" size="lg" className="hidden sm:inline-flex" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p
                    data-slot="agenda-headline"
                    className="text-2xl leading-tight font-semibold tracking-tight break-words tabular-nums sm:text-3xl"
                  >
                    {meeting.glanceLabel}
                  </p>
                  <p className="flex items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
                    <Clock aria-hidden="true" className="size-3.5 shrink-0 text-brand" />
                    <time dateTime={meeting.startsAt}>{meeting.timeLabel}</time> · {meeting.minutes} min
                  </p>
                  <p className="flex flex-wrap items-center gap-2 text-base break-words">
                    <PersonAvatar seed={meeting.otherId} className="size-8" />
                    <span>
                    With{" "}
                    <Link
                      href={`/directory/${meeting.otherId}`}
                      className="rounded-sm font-medium underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    >
                      {meeting.otherName}
                    </Link>
                    </span>
                  </p>
                  {meeting.bookedByOrganizer && <Badge variant="violet">{BOOKED_BY_ORGANIZER}</Badge>}
                </div>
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
