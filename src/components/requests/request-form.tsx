"use client";

import { useActionState, useState } from "react";
import { Send } from "lucide-react";

import { sendRequest, type RequestFormState } from "@/app/(app)/requests/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { messageCharsLeft, REQUEST_MESSAGE_MAX, type SlotDay } from "@/lib/domain/meeting-requests";
import { cn } from "@/lib/utils";

const initialState: RequestFormState = {};

/**
 * "Request a meeting": pick one free slot and add an optional message of up to 300 characters.
 * The server action validates again; the database decides whether the request is allowed.
 */
export function RequestForm({ toAttendeeId, toName, days }: { toAttendeeId: string; toName: string; days: SlotDay[] }) {
  const [state, formAction, pending] = useActionState(sendRequest, initialState);
  const [slotId, setSlotId] = useState("");
  const [message, setMessage] = useState("");
  const left = messageCharsLeft(message);
  const tooLong = left < 0;

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="toAttendeeId" value={toAttendeeId} />

      <fieldset className="space-y-4">
        <legend className="text-sm font-medium">Pick a time that is free for both of you</legend>
        {days.map((day) => (
          <div key={day.day} className="space-y-2">
            <h3 className="text-sm text-muted-foreground">{day.label}</h3>
            <div className="flex flex-wrap gap-2">
              {day.slots.map((slot) => (
                <label
                  key={slot.id}
                  className={cn(
                    "cursor-pointer rounded-md border px-3 py-2 text-sm tabular-nums transition-colors hover:bg-accent",
                    "has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground",
                    "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
                  )}
                >
                  <input
                    type="radio"
                    name="slotId"
                    value={slot.id}
                    checked={slotId === slot.id}
                    onChange={() => setSlotId(slot.id)}
                    className="sr-only"
                    required
                  />
                  {slot.label}
                </label>
              ))}
            </div>
          </div>
        ))}
      </fieldset>

      <div className="space-y-2">
        <Label htmlFor="request-message">Message (optional)</Label>
        <Textarea
          id="request-message"
          name="message"
          rows={4}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          placeholder={`Say hello and why you would like to meet ${toName}.`}
          aria-describedby="request-message-count"
          aria-invalid={tooLong}
        />
        <p id="request-message-count" className={cn("text-xs", tooLong ? "text-destructive" : "text-muted-foreground")}>
          {tooLong
            ? `${-left} characters over the ${REQUEST_MESSAGE_MAX} limit`
            : `${left} of ${REQUEST_MESSAGE_MAX} characters left`}
        </p>
      </div>

      <div aria-live="polite" className="text-sm text-destructive">
        {state.error}
      </div>

      <Button type="submit" disabled={pending || tooLong || slotId === ""}>
        <Send aria-hidden="true" />
        {pending ? "Sending…" : `Send request to ${toName}`}
      </Button>
    </form>
  );
}
