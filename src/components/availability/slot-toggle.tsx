"use client";

import { useActionState } from "react";
import { Ban, CalendarCheck } from "lucide-react";

import { setSlotAvailability, type AvailabilityFormState } from "@/app/(app)/availability/actions";
import { FormMessage, SubmitButton } from "@/components/forms/form";
import { useSubmitLock } from "@/components/requests/submit-lock";

const initialState: AvailabilityFormState = {};

/**
 * "Block" / "Make available" for one slot of the attendee's own day view. Only the slot id and the
 * wanted state are posted; the server derives the attendee from the session and the database
 * re-checks (NW020 when a meeting was booked in that slot meanwhile).
 */
export function SlotToggle({ slotId, label, blocked }: { slotId: string; label: string; blocked: boolean }) {
  const [state, formAction, pending] = useActionState(setSlotAvailability, initialState);
  const onSubmit = useSubmitLock(pending);

  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col items-stretch gap-1 sm:items-end">
      <input type="hidden" name="slotId" value={slotId} />
      <input type="hidden" name="blocked" value={blocked ? "false" : "true"} />
      <SubmitButton
        size="sm"
        variant={blocked ? "outline" : "secondary"}
        pending={pending}
        pendingLabel={blocked ? "Opening…" : "Blocking…"}
        aria-label={blocked ? `Make ${label} available again` : `Block ${label}: I cannot meet then`}
        className="h-11 sm:h-8"
      >
        {blocked ? <CalendarCheck aria-hidden="true" /> : <Ban aria-hidden="true" />}
        {blocked ? "Make available" : "Block"}
      </SubmitButton>
      <FormMessage error={pending ? null : state.error} />
    </form>
  );
}
