"use client";

import { useActionState, useState } from "react";
import { Ban } from "lucide-react";

import { blockPerson, type SafetyFormState } from "@/app/(app)/directory/[id]/actions";
import { FormMessage } from "@/components/forms/form";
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

const initialState: SafetyFormState = {};

/** "Block" button and its confirmation. On success the action redirects to the Blocked list. */
export function BlockDialog({ eventId, attendeeId, name }: { eventId: string; attendeeId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(blockPerson, initialState);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Ban aria-hidden="true" />
          Block
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form action={formAction} className="grid gap-4">
          <input type="hidden" name="eventId" value={eventId} />
          <input type="hidden" name="attendeeId" value={attendeeId} />
          <DialogHeader>
            <DialogTitle>Block {name}?</DialogTitle>
            <DialogDescription>
              You will not see each other in the directory or recommendations, and neither of you can request a meeting
              or send messages. {name} is not told. You can unblock them any time from your Blocked list.
            </DialogDescription>
          </DialogHeader>
          <FormMessage error={state.error} />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {ACTIONS.cancel}
              </Button>
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Blocking…" : `Block ${name}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
