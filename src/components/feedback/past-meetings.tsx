import Link from "next/link";

import { FeedbackForm } from "@/components/feedback/feedback-form";
import { MeetingOutcomeControl } from "@/components/feedback/meeting-outcome-control";
import type { AgendaDay } from "@/lib/domain/agenda";
import type { MyFeedback } from "@/lib/domain/meeting-feedback";

type Props = {
  days: AgendaDay[];
  /** The caller's own feedback by meeting id (only they can read it). */
  feedback: Record<string, MyFeedback>;
  /** Meetings whose slot has ended and that were not cancelled; decided on the server, so both sides agree. */
  open: ReadonlySet<string>;
};

/**
 * Meetings that are over (NET-07-5), by day: when and where they were, who with, and the two things an
 * attendee can do about them: say whether it happened, and rate it. Both stay closed ("once the meeting
 * is over") for a meeting that was marked early and has not ended yet. Everything typed here is private
 * to the caller; organizers see totals only.
 */
export function PastMeetings({ days, feedback, open }: Props) {
  return (
    <div className="space-y-8">
      {days.map((day) => (
        <section key={day.day} aria-labelledby={`past-day-${day.day}`} className="space-y-3">
          <h3 id={`past-day-${day.day}`} className="text-base font-semibold">
            {day.label}
          </h3>
          <ul aria-label={`Past meetings on ${day.label}`} className="space-y-3">
            {day.meetings.map((meeting) => {
              const mine = feedback[meeting.id] ?? null;
              return (
                <li key={meeting.id} className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
                  <div className="min-w-0 space-y-1">
                    <p className="text-lg leading-tight font-semibold break-words tabular-nums">{meeting.glanceLabel}</p>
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
                  </div>

                  {open.has(meeting.id) ? (
                    <div className="space-y-5 border-t pt-4">
                      <MeetingOutcomeControl
                        meetingId={meeting.id}
                        name={meeting.otherName}
                        status={meeting.status}
                        answer={mine?.happened ?? null}
                      />
                      <FeedbackForm meetingId={meeting.id} name={meeting.otherName} initial={mine} />
                    </div>
                  ) : (
                    <p className="border-t pt-4 text-sm text-muted-foreground">
                      You can say whether this meeting happened and leave feedback once it is over, after {meeting.endLabel}.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
