"use client";

import { useActionState, useState } from "react";
import { CalendarX2 } from "lucide-react";

import { cancelMeeting, type AgendaFormState } from "@/app/(app)/agenda/actions";
import { FormMessage, SubmitButton } from "@/components/forms/form";
import { useSubmitLock } from "@/components/requests/submit-lock";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ACTIONS } from "@/config/copy";

const initialState: AgendaFormState = {};

/**
 * "Cancel meeting" with a confirmation. The slot and table become free; the other person is told.
 * The dialog's way out is "Close" (not "Cancel", which would sit next to "Cancel meeting" and mean
 * the opposite). One click at a time: the confirm button shows "Cancelling…" and is locked while
 * it runs.
 */
export function CancelMeetingDialog({ meetingId, name, when }: { meetingId: string; name: string; when: string }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(cancelMeeting, initialState);
  const onSubmit = useSubmitLock(pending);

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="h-11 sm:h-8" aria-label={`Cancel the meeting with ${name}`}>
          <CalendarX2 aria-hidden="true" />
          Cancel
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form action={formAction} onSubmit={onSubmit} className="grid gap-4">
          <input type="hidden" name="meetingId" value={meetingId} />
          <DialogHeader className="pr-8">
            <DialogTitle className="leading-snug">Cancel your meeting with {name}?</DialogTitle>
            <DialogDescription>
              {when}. The time and the table become free for others, and {name} sees the meeting as cancelled. This cannot be
              undone; to move the meeting instead, choose Propose new time.
            </DialogDescription>
          </DialogHeader>
          <FormMessage error={pending ? null : state.error} />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" className="h-11 sm:h-9" disabled={pending}>
                {ACTIONS.close}
              </Button>
            </DialogClose>
            <SubmitButton variant="destructive" pending={pending} pendingLabel="Cancelling…" className="h-11 sm:h-9">
              Cancel meeting
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
