"use client";

import Link from "next/link";
import { CalendarClock } from "lucide-react";

import { proposeNewTime } from "@/app/(app)/agenda/actions";
import { SlotForm } from "@/components/requests/slot-form";
import { Button } from "@/components/ui/button";
import { ACTIONS } from "@/config/copy";
import type { SlotDay } from "@/lib/domain/meeting-requests";

/** "Propose a new time" for a scheduled meeting: nothing moves until the other person accepts. */
export function RescheduleForm({ meetingId, otherName, days }: { meetingId: string; otherName: string; days: SlotDay[] }) {
  return (
    <SlotForm
      serverAction={proposeNewTime}
      hiddenFields={{ meetingId }}
      days={days}
      legend="Pick a new time that is free for both of you"
      placeholder={`Tell ${otherName} why you would like to move the meeting.`}
      submitLabel="Propose this time"
      submitAriaLabel={`Propose this time to ${otherName}`}
      pickPrompt="Pick a time to propose it."
      icon={CalendarClock}
      cancel={
        <Button asChild variant="outline" className="h-11 w-full sm:h-9 sm:w-auto">
          <Link href="/agenda">{ACTIONS.cancel}</Link>
        </Button>
      }
    />
  );
}
