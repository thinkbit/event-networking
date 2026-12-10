import Link from "next/link";
import { CalendarClock, MapPin } from "lucide-react";

import { CancelMeetingDialog } from "@/components/agenda/cancel-meeting-dialog";
import { Button } from "@/components/ui/button";
import type { AgendaDay } from "@/lib/domain/agenda";

/** Scheduled meetings by day: time, table, the other person, and Cancel / Propose new time. */
export function AgendaList({ days }: { days: AgendaDay[] }) {
  return (
    <div className="space-y-6">
      {days.map((day) => (
        <section key={day.day} aria-labelledby={`day-${day.day}`} className="space-y-3">
          <h2 id={`day-${day.day}`} className="text-lg font-semibold">
            {day.label}
          </h2>
          <ul aria-label={`Meetings on ${day.label}`} className="space-y-3">
            {day.meetings.map((meeting) => (
              <li key={meeting.id} className="space-y-3 rounded-xl border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="flex items-center gap-1.5 font-medium tabular-nums">
                      <CalendarClock aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                      {meeting.timeLabel}
                    </p>
                    <p className="truncate text-sm">
                      With{" "}
                      <Link href={`/directory/${meeting.otherId}`} className="font-medium underline-offset-4 hover:underline">
                        {meeting.otherName}
                      </Link>
                    </p>
                    <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      <MapPin aria-hidden="true" className="size-4 shrink-0 text-brand" />
                      {meeting.locationName}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/agenda/${meeting.id}/reschedule`} aria-label={`Propose a new time for the meeting with ${meeting.otherName}`}>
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
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
