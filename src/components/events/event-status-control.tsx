"use client";

import { useActionState } from "react";

import { changeEventStatus, type StatusFormState } from "@/app/(app)/organize/events/actions";
import { ConfirmAction } from "@/components/events/confirm-action";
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
  const next = nextEventStatus(status);

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{HELP[status]}</p>
      {next === "open" && (
        <form action={formAction}>
          <input type="hidden" name="eventId" value={eventId} />
          <input type="hidden" name="status" value={next} />
          <Button type="submit" disabled={pending} className="w-full sm:w-auto">
            {pending ? "Updating…" : statusActionLabel(next)}
          </Button>
        </form>
      )}
      {next === "closed" && (
        <ConfirmAction
          action={formAction}
          fields={
            <>
              <input type="hidden" name="eventId" value={eventId} />
              <input type="hidden" name="status" value={next} />
            </>
          }
          trigger={pending ? "Updating…" : statusActionLabel(next)}
          triggerProps={{ variant: "outline", disabled: pending, className: "w-full sm:w-auto" }}
          title={`Close "${eventName}"?`}
          description="Attendees can no longer join or book meetings. This cannot be undone."
          confirmLabel="Close event"
          confirmVariant="destructive"
        />
      )}
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
    </div>
  );
}
