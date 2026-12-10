"use client";

import { useActionState, useState } from "react";
import { CalendarX2 } from "lucide-react";

import { cancelMeeting, type AgendaFormState } from "@/app/(app)/agenda/actions";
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

const initialState: AgendaFormState = {};

/** "Cancel meeting" with a confirmation. The slot and table become free; the other person is told. */
export function CancelMeetingDialog({ meetingId, name, when }: { meetingId: string; name: string; when: string }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(cancelMeeting, initialState);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Cancel the meeting with ${name}`}>
          <CalendarX2 aria-hidden="true" />
          Cancel
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form action={formAction} className="grid gap-4">
          <input type="hidden" name="meetingId" value={meetingId} />
          <DialogHeader>
            <DialogTitle>Cancel your meeting with {name}?</DialogTitle>
            <DialogDescription>
              {when}. The time and the table become free for others, and {name} sees the meeting as cancelled. To move it
              instead, choose Propose new time.
            </DialogDescription>
          </DialogHeader>
          <div aria-live="polite" className="text-sm text-destructive">
            {state.error}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Keep meeting
              </Button>
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Cancelling…" : "Cancel meeting"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
