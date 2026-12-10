"use client";

import { useActionState, useId, useState, useTransition, type FormEvent } from "react";

import { reviewReport, type ReviewFormState } from "@/app/(app)/organize/reports/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ORGANIZER_NOTE_MAX } from "@/lib/domain/reports";

const initialState: ReviewFormState = {};

type ReviewFormProps = {
  reportId: string;
  eventId: string;
  /** The status filter of the page, so the redirect returns to the same view. */
  filter: string;
  reportedName: string;
  /** True when the reported person already left the event, so there is nothing to remove. */
  alreadyRemoved: boolean;
};

/** Dismiss or action one open report. "Also remove from the event" is offered only with Mark actioned. */
export function ReviewForm({ reportId, eventId, filter, reportedName, alreadyRemoved }: ReviewFormProps) {
  const uid = useId();
  const [state, formAction] = useActionState(reviewReport, initialState);
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState("");
  const [remove, setRemove] = useState(false);

  // Posts through onSubmit rather than action={...}: React resets a form after an action finishes,
  // which would clear the ticked box and the note when the server answers with an error.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const data = new FormData(event.currentTarget, submitter);
    startTransition(() => formAction(data));
  }

  return (
    <form onSubmit={submit} className="grid gap-3 border-t pt-4">
      <input type="hidden" name="reportId" value={reportId} />
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="filter" value={filter} />

      <div className="grid gap-1.5">
        <Label htmlFor={`${uid}-note`}>Your note (optional, only organizers see it)</Label>
        <Textarea
          id={`${uid}-note`}
          name="note"
          rows={2}
          maxLength={ORGANIZER_NOTE_MAX}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          className="max-w-full"
        />
      </div>

      {!alreadyRemoved && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="removeAttendee"
            checked={remove}
            onChange={(event) => setRemove(event.target.checked)}
            className="mt-0.5 size-4 accent-(--brand)"
          />
          <span>
            Also remove {reportedName} from the event
            <span className="block text-xs text-muted-foreground">
              Only applies with Mark actioned. They leave the directory and lose access to the event.
            </span>
          </span>
        </label>
      )}

      <div aria-live="polite" className="text-sm text-destructive empty:hidden">
        {state.error}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="status" value="actioned" disabled={pending}>
          {pending ? "Saving…" : "Mark actioned"}
        </Button>
        <Button type="submit" name="status" value="dismissed" variant="outline" disabled={pending || remove}>
          Dismiss
        </Button>
      </div>
      {remove && (
        <p className="text-xs text-muted-foreground">Removing someone applies to Mark actioned, so Dismiss is off.</p>
      )}
    </form>
  );
}
