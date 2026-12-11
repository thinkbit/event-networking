"use client";

import { useId, useState, useTransition } from "react";
import { Check, X } from "lucide-react";

import { setMeetingHappened } from "@/app/(app)/agenda/feedback-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { outcomeLabel } from "@/lib/domain/meeting-feedback";
import type { MeetingStatus } from "@/lib/supabase/types";

type Props = {
  meetingId: string;
  /** The other person, for the accessible names. */
  name: string;
  /** The meeting's status now (shared by both attendees). */
  status: MeetingStatus;
  /** What the caller answered before, or null. Only the caller can read it. */
  answer: boolean | null;
};

/**
 * "Did this meeting happen?" (NET-07-5). Either attendee answers Yes or No after the slot ended; the
 * database sets the meeting to held (anyone says yes) or no-show (nobody does) and never overwrites an
 * organizer's mark, so the status shown is what the database answers, not what was pressed. The two
 * buttons are a toggle pair (aria-pressed) and the result is read out in a polite live region that is
 * always on the page.
 */
export function MeetingOutcomeControl({ meetingId, name, status: initialStatus, answer: initialAnswer }: Props) {
  const [status, setStatus] = useState(initialStatus);
  const [answer, setAnswer] = useState(initialAnswer);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const labelId = useId();

  function choose(happened: boolean) {
    if (pending || answer === happened) return;
    setError(null);
    setMessage("");
    startTransition(async () => {
      const result = await setMeetingHappened({ meetingId, happened: happened ? "yes" : "no" });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setAnswer(result.happened);
      setStatus(result.status);
      const agrees = result.happened ? result.status === "held" : result.status === "no_show";
      setMessage(
        agrees
          ? `Saved. This meeting is marked as ${outcomeLabel(result.status).toLowerCase()}.`
          : `Saved. It stays marked as ${outcomeLabel(result.status).toLowerCase()} because the other person or an organizer marked it differently.`,
      );
    });
  }

  return (
    <div role="group" aria-labelledby={labelId} className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <p id={labelId} className="text-sm font-medium">
          Did this meeting with {name} happen?
        </p>
        <Badge variant={status === "scheduled" ? "outline" : "secondary"}>{outcomeLabel(status)}</Badge>
      </div>
      <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:flex sm:flex-wrap">
        <Button
          type="button"
          variant={answer === true ? "default" : "outline"}
          size="sm"
          className="h-11 sm:h-8"
          aria-pressed={answer === true}
          disabled={pending}
          onClick={() => choose(true)}
        >
          <Check aria-hidden="true" />
          Yes, it happened
        </Button>
        <Button
          type="button"
          variant={answer === false ? "default" : "outline"}
          size="sm"
          className="h-11 sm:h-8"
          aria-pressed={answer === false}
          disabled={pending}
          onClick={() => choose(false)}
        >
          <X aria-hidden="true" />
          No, it did not happen
        </Button>
      </div>
      <div aria-live="polite" className="min-w-0 text-sm empty:hidden">
        {error ? <p className="text-destructive">{error}</p> : message ? <p className="text-success">{message}</p> : null}
      </div>
    </div>
  );
}
