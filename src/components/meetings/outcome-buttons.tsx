"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";

import { markMeetingOutcome, type OutcomeState } from "@/app/(app)/organize/meetings/actions";
import { Button } from "@/components/ui/button";
import { outcomeOptions, type MeetingOutcome } from "@/lib/domain/meetings";
import type { MeetingStatus } from "@/lib/supabase/types";

const LABELS: Record<MeetingOutcome, string> = { held: "Held", no_show: "No-show" };

function OutcomeButton({ outcome, label }: { outcome: MeetingOutcome; label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" name="status" value={outcome} size="sm" variant="outline" disabled={pending} aria-label={label}>
      {pending ? "Saving…" : LABELS[outcome]}
    </Button>
  );
}

type OutcomeButtonsProps = {
  meetingId: string;
  status: MeetingStatus;
  /** "Sample Attendee 01 and Sample Attendee 02": names the meeting for screen readers. */
  who: string;
};

/**
 * Held / No-show buttons of one meeting row. Offers only the outcomes still possible
 * (nothing for a cancelled meeting) and shows the server's answer under the buttons.
 */
export function OutcomeButtons({ meetingId, status, who }: OutcomeButtonsProps) {
  const [state, formAction] = useActionState<OutcomeState, FormData>(markMeetingOutcome, null);
  const options = outcomeOptions(status);

  if (options.length === 0) {
    return <span className="text-xs text-muted-foreground">{status === "cancelled" ? "Cancelled" : "—"}</span>;
  }

  return (
    <form action={formAction} className="space-y-1">
      <input type="hidden" name="meetingId" value={meetingId} />
      <div className="flex flex-wrap gap-1.5">
        {options.map((outcome) => (
          <OutcomeButton key={outcome} outcome={outcome} label={`Mark the meeting of ${who} as ${LABELS[outcome].toLowerCase()}`} />
        ))}
      </div>
      <p role="status" aria-live="polite" className={state && !state.ok ? "text-xs text-destructive" : "sr-only"}>
        {state?.message}
      </p>
    </form>
  );
}
