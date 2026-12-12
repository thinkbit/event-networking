"use client";

import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";

import { setNoteShared, type ShareNoteState } from "@/app/(app)/leads/actions";
import { Button } from "@/components/ui/button";

function SubmitButton({ shared, who }: { shared: boolean; who: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" variant="outline" disabled={pending}>
      {/* The visible words come first and are part of the accessible name; the lead's name is added for screen readers. */}
      {pending ? "Saving…" : shared ? "Stop sharing" : "Share note"}
      <span className="sr-only">{shared ? ` note about ${who}` : ` about ${who}`}</span>
    </Button>
  );
}

type ShareNoteFormProps = {
  contactId: string;
  /** Your own note (you wrote it; only you can read it unless you share it). */
  note: string;
  shared: boolean;
  /** Name of the lead, for screen readers. */
  who: string;
};

/**
 * Your note about one lead and the switch that decides whether organizers see it in your lead
 * report. Shows the server's answer; focus moves to it so keyboard users are not dropped at the top
 * of the page when the button changes.
 */
export function ShareNoteForm({ contactId, note, shared, who }: ShareNoteFormProps) {
  const [state, formAction] = useActionState<ShareNoteState, FormData>(setNoteShared, null);
  const message = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (state) message.current?.focus();
  }, [state]);

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="contactId" value={contactId} />
      <input type="hidden" name="shared" value={shared ? "false" : "true"} />
      <p className="text-sm break-words whitespace-pre-wrap">{note}</p>
      <p className="text-xs text-muted-foreground">{shared ? "Shared with the organizers" : "Private: only you can read it"}</p>
      <SubmitButton shared={shared} who={who} />
      <p
        ref={message}
        tabIndex={-1}
        role="status"
        aria-live="polite"
        className={state && !state.ok ? "text-xs text-destructive" : "sr-only"}
      >
        {state?.message}
      </p>
    </form>
  );
}
