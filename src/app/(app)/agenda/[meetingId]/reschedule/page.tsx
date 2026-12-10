import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarX2 } from "lucide-react";
import { z } from "zod";

import { EmptyState } from "@/components/empty-state";
import { RescheduleForm } from "@/components/requests/reschedule-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getActiveAttendance } from "@/lib/attendee/attendance";
import { groupSlotsByDay } from "@/lib/domain/meeting-requests";
import { loadMyScheduledMeeting } from "@/lib/meetings/agenda";
import { loadFreeSlots } from "@/lib/meetings/requests";
import { formatSlotLabel } from "@/lib/domain/slots";

export const metadata: Metadata = { title: "Propose a new time" };

/**
 * Propose a new time for one of the caller's own scheduled meetings. An unknown id, someone
 * else's meeting or a cancelled one is a plain 404. Nothing moves until the other person accepts.
 */
export default async function ReschedulePage({ params }: PageProps<"/agenda/[meetingId]/reschedule">) {
  const { meetingId } = await params;
  if (!z.uuid().safeParse(meetingId).success) notFound();

  const { active } = await getActiveAttendance();
  if (!active) notFound();
  const meeting = await loadMyScheduledMeeting(active.event.id, active.attendeeId, meetingId);
  if (!meeting) notFound();

  const slots = await loadFreeSlots(active.event.id, active.attendeeId, meeting.otherId);
  const days = groupSlotsByDay(slots, active.event.timeZone);
  const now = formatSlotLabel({ startsAt: new Date(meeting.startsAt), endsAt: new Date(meeting.endsAt) }, active.event.timeZone);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/agenda">
          <ArrowLeft aria-hidden="true" />
          Back to my agenda
        </Link>
      </Button>

      <Card>
        <CardHeader>
          <CardTitle>
            <h1>Propose a new time to {meeting.otherName}</h1>
          </CardTitle>
          <CardDescription>
            Your meeting is now {now} at {meeting.locationName}. It only moves when {meeting.otherName} accepts; until then
            it stays as it is.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {days.length === 0 ? (
            <EmptyState
              icon={CalendarX2}
              title="No other free time slots"
              description="There is no other time that is free for both of you. Check back later, or cancel the meeting from your agenda."
            />
          ) : (
            <RescheduleForm meetingId={meeting.id} otherName={meeting.otherName} days={days} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
