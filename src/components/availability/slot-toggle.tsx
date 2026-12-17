"use client";

import { useActionState } from "react";
import { Ban, CalendarCheck, Loader2 } from "lucide-react";

import { setSlotAvailability, type AvailabilityFormState } from "@/app/(app)/availability/actions";
import { FormMessage } from "@/components/forms/form";
import { useSubmitLock } from "@/components/requests/submit-lock";
import { Button } from "@/components/ui/button";
import { slotToggleText } from "@/lib/domain/availability";

const initialState: AvailabilityFormState = {};

/**
 * "Block" / "Make available" for one slot of the attendee's own day view. Only the slot id and the
 * wanted state are posted; the server derives the attendee from the session and the database
 * re-checks (NW020 when a meeting was booked in that slot meanwhile).
 *
 * Keyboard (NET-05-4): while the action runs the button is `aria-disabled`, not `disabled`. A
 * disabled button drops the keyboard focus to the top of the page, so a keyboard user had to Tab
 * back to the slot after every Block. The submit lock stops a second post instead, and the same
 * button (now "Make available") keeps the focus when the page refreshes.
 */
export function SlotToggle({ slotId, label, blocked }: { slotId: string; label: string; blocked: boolean }) {
  const [state, formAction, pending] = useActionState(setSlotAvailability, initialState);
  const onSubmit = useSubmitLock(pending);
  const { text, name } = slotToggleText(label, blocked, pending);
  const Icon = pending ? Loader2 : blocked ? CalendarCheck : Ban;

  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col items-stretch gap-1 sm:items-end">
      <input type="hidden" name="slotId" value={slotId} />
      <input type="hidden" name="blocked" value={blocked ? "false" : "true"} />
      <Button
        type="submit"
        size="sm"
        variant={blocked ? "outline" : "secondary"}
        aria-disabled={pending || undefined}
        aria-label={name}
        className="h-11 w-full aria-disabled:cursor-progress aria-disabled:opacity-70 sm:h-8 sm:w-auto"
      >
        <Icon aria-hidden="true" className={pending ? "animate-spin motion-reduce:animate-none" : undefined} />
        {text}
      </Button>
      <FormMessage error={pending ? null : state.error} />
    </form>
  );
}
