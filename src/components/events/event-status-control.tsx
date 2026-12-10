"use client";

import { useActionState, useTransition } from "react";

import { changeEventStatus, type StatusFormState } from "@/app/(app)/organize/events/actions";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormMessage, SubmitButton } from "@/components/forms/form";
import { Button } from "@/components/ui/button";
import { nextEventStatus, statusActionLabel } from "@/lib/domain/events";
import type { EventStatus } from "@/lib/supabase/types";

const HELP: Record<EventStatus, string> = {
  draft: "Draft events are visible only to organizers. Open the event to let invited attendees join.",
  open: "Attendees can join and book meetings. Close the event when it is over; this cannot be undone.",
  closed: "This event is closed. Attendees can no longer join or book meetings.",
};

const initialState: StatusFormState = {};

/** Moves an event to its next status (draft -> open -> closed). Owners and admins only. */
export function EventStatusControl({ eventId, eventName, status }: { eventId: string; eventName: string; status: EventStatus }) {
  const [state, formAction, pending] = useActionState(changeEventStatus, initialState);
  const [, startTransition] = useTransition();
  const next = nextEventStatus(status);

  function submit(target: EventStatus) {
    const data = new FormData();
    data.set("eventId", eventId);
    data.set("status", target);
    startTransition(() => formAction(data));
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{HELP[status]}</p>
      {next === "closed" ? (
        <ConfirmDialog
          trigger={
            <Button type="button" variant="outline" disabled={pending}>
              {pending ? "Updating…" : statusActionLabel(next)}
            </Button>
          }
          title={`Close "${eventName}"?`}
          description="Attendees can no longer join or book meetings. This cannot be undone."
          confirmLabel={statusActionLabel(next)}
          pending={pending}
          onConfirm={() => submit(next)}
        />
      ) : (
        next && (
          <form action={formAction}>
            <input type="hidden" name="eventId" value={eventId} />
            <input type="hidden" name="status" value={next} />
            <SubmitButton pending={pending} pendingLabel="Updating…">
              {statusActionLabel(next)}
            </SubmitButton>
          </form>
        )
      )}
      <FormMessage error={state.error} />
    </div>
  );
}
