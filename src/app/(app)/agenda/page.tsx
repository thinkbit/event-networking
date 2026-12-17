import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, CalendarX2 } from "lucide-react";

import { AgendaList } from "@/components/agenda/agenda-list";
import { EmptyState } from "@/components/empty-state";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { ResultNotice } from "@/components/requests/result-notice";
import { PastMeetings } from "@/components/feedback/past-meetings";
import { Button } from "@/components/ui/button";
import { getActiveAttendance, type Attendance } from "@/lib/attendee/attendance";
import { groupAgendaByDay, splitAgenda } from "@/lib/domain/agenda";
import { canGiveFeedback, splitUpcomingPast } from "@/lib/domain/meeting-feedback";
import { noticeFor } from "@/lib/domain/meeting-requests";
import { loadAgenda } from "@/lib/meetings/agenda";
import { loadMyFeedback } from "@/lib/meetings/feedback";

export const metadata: Metadata = { title: "My agenda" };

const NOTICES: Record<string, string> = {
  cancelled: "Meeting cancelled. The time and the table are free again, and the other person sees it as cancelled.",
};

/**
 * The attendee's agenda for the current event: upcoming meetings by day with time, table and the
 * other person, each with Cancel and Propose new time; meetings that are over are listed apart with
 * "Did it happen?" and private feedback (NET-07-5); cancelled meetings are listed last.
 */
export default async function AgendaPage({ searchParams }: PageProps<"/agenda">) {
  const { active } = await getActiveAttendance();
  const { result } = await searchParams;
  const notice = noticeFor(NOTICES, result);

  return (
    <Page width="narrow">
      <PageHeader
        title="My agenda"
        description={
          active
            ? `Your confirmed meetings at ${active.event.name}: when, where and with whom. Times are in the event's time zone.`
            : "Your agenda belongs to an event. Join an event to book meetings."
        }
      />

      {notice && <ResultNotice>{notice}</ResultNotice>}

      {active ? (
        <Meetings active={active} />
      ) : (
        <EmptyState
          icon={CalendarClock}
          title="No event yet"
          description="Join an event with its code to start booking meetings."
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

async function Meetings({ active }: { active: Attendance }) {
  const meetings = await loadAgenda(active.event.id, active.attendeeId);
  const { cancelled } = splitAgenda(meetings);
  const now = new Date();
  const { upcoming, past } = splitUpcomingPast(meetings, now);
  const timeZone = active.event.timeZone;
  // Only the caller's own feedback comes back (RLS), and only for meetings that are over.
  const feedback = await loadMyFeedback(active.event.id, active.attendeeId, past.map((m) => m.id));
  const open = new Set(past.filter((m) => canGiveFeedback(m, now)).map((m) => m.id));

  return (
    <>
      {upcoming.length === 0 && past.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="No meetings booked yet"
          description="When someone accepts your request, or you accept theirs, the meeting shows up here with its time and table."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link href="/recommendations">See recommended people</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/requests">Meeting requests</Link>
              </Button>
            </div>
          }
        />
      ) : (
        <AgendaList days={groupAgendaByDay(upcoming, timeZone)} />
      )}

      {past.length > 0 && (
        <Section
          variant="plain"
          id="past-heading"
          title="Past meetings"
          description="Say whether each meeting happened and how useful it was. Only you can see your feedback; organizers see totals only."
        >
          <PastMeetings days={groupAgendaByDay(past, timeZone)} feedback={Object.fromEntries(feedback)} open={open} />
        </Section>
      )}

      {cancelled.length > 0 && (
        <Section
          variant="plain"
          id="cancelled-heading"
          title={
            <span className="flex items-center gap-2">
              <CalendarX2 aria-hidden="true" className="size-5 text-muted-foreground" />
              Cancelled
            </span>
          }
          description="These times and tables are free again."
        >
          <ul aria-label="Cancelled meetings" className="space-y-2">
            {groupAgendaByDay(cancelled, timeZone).flatMap((day) =>
              day.meetings.map((meeting) => (
                <li key={meeting.id} className="rounded-xl border border-dashed bg-card px-4 py-3 text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">{meeting.otherName}</span>
                  {`, ${day.label}, ${meeting.timeLabel}, ${meeting.locationName}. This meeting was cancelled.`}
                </li>
              )),
            )}
          </ul>
        </Section>
      )}
    </>
  );
}
