"use client";

import { useActionState, useState } from "react";
import { Send } from "lucide-react";

import { sendRequest, type RequestFormState } from "@/app/(app)/requests/actions";
import { MessageField } from "@/components/requests/message-field";
import { SlotPicker } from "@/components/requests/slot-picker";
import { Button } from "@/components/ui/button";
import { messageCharsLeft, type SlotDay } from "@/lib/domain/meeting-requests";

const initialState: RequestFormState = {};

/**
 * "Request a meeting": pick one free slot and add an optional message of up to 300 characters.
 * The server action validates again; the database decides whether the request is allowed.
 */
export function RequestForm({ toAttendeeId, toName, days }: { toAttendeeId: string; toName: string; days: SlotDay[] }) {
  const [state, formAction, pending] = useActionState(sendRequest, initialState);
  const [slotId, setSlotId] = useState("");
  const [message, setMessage] = useState("");

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="toAttendeeId" value={toAttendeeId} />
      <SlotPicker days={days} value={slotId} onChange={setSlotId} legend="Pick a time that is free for both of you" />
      <MessageField
        value={message}
        onChange={setMessage}
        placeholder={`Say hello and why you would like to meet ${toName}.`}
      />

      <div aria-live="polite" className="text-sm text-destructive">
        {state.error}
      </div>

      <Button type="submit" disabled={pending || messageCharsLeft(message) < 0 || slotId === ""}>
        <Send aria-hidden="true" />
        {pending ? "Sending…" : `Send request to ${toName}`}
      </Button>
    </form>
  );
}
