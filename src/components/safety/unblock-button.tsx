"use client";

import { useActionState } from "react";

import { unblockPerson, type SafetyFormState } from "@/app/(app)/directory/[id]/actions";
import { FormMessage } from "@/components/forms/form";
import { Button } from "@/components/ui/button";

const initialState: SafetyFormState = {};

/** One row's "Unblock" form. Works without JavaScript; on success the action redirects back to the list. */
export function UnblockButton({ eventId, attendeeId, name }: { eventId: string; attendeeId: string; name: string }) {
  const [state, formAction, pending] = useActionState(unblockPerson, initialState);
  return (
    <form action={formAction} className="flex flex-col items-end gap-1">
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="attendeeId" value={attendeeId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending} aria-label={`Unblock ${name}`}>
        {pending ? "Unblocking…" : "Unblock"}
      </Button>
      <FormMessage error={state.error} className="text-xs" />
    </form>
  );
}
