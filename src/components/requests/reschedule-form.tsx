"use client";

import { useActionState, useState } from "react";
import { CalendarClock } from "lucide-react";

import { proposeNewTime, type AgendaFormState } from "@/app/(app)/agenda/actions";
import { MessageField } from "@/components/requests/message-field";
import { SlotPicker } from "@/components/requests/slot-picker";
import { Button } from "@/components/ui/button";
import { messageCharsLeft, type SlotDay } from "@/lib/domain/meeting-requests";

const initialState: AgendaFormState = {};

/** "Propose a new time" for a scheduled meeting: nothing moves until the other person accepts. */
export function RescheduleForm({ meetingId, otherName, days }: { meetingId: string; otherName: string; days: SlotDay[] }) {
  const [state, formAction, pending] = useActionState(proposeNewTime, initialState);
  const [slotId, setSlotId] = useState("");
  const [message, setMessage] = useState("");

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="meetingId" value={meetingId} />
      <SlotPicker days={days} value={slotId} onChange={setSlotId} legend="Pick a new time that is free for both of you" />
      <MessageField value={message} onChange={setMessage} placeholder={`Tell ${otherName} why you would like to move the meeting.`} />

      <div aria-live="polite" className="text-sm text-destructive">
        {state.error}
      </div>

      <Button type="submit" disabled={pending || messageCharsLeft(message) < 0 || slotId === ""}>
        <CalendarClock aria-hidden="true" />
        {pending ? "Sending…" : `Propose this time to ${otherName}`}
      </Button>
    </form>
  );
}
