"use client";

import { useActionState } from "react";

import { joinEvent, type JoinState } from "@/app/(app)/event-actions";
import { Field, SubmitButton } from "@/components/forms/form";
import { Input } from "@/components/ui/input";

const initialState: JoinState = {};

type JoinEventFormProps = {
  /** Prefilled code (invite link). */
  defaultCode?: string;
  submitLabel?: string;
};

/** Enter a join code (or confirm the one from an invite link) to become an attendee of that event. */
export function JoinEventForm({ defaultCode = "", submitLabel = "Join event" }: JoinEventFormProps) {
  const [state, formAction, pending] = useActionState(joinEvent, initialState);

  return (
    <form action={formAction} className="space-y-3">
      <Field
        id="join-code"
        label="Join code"
        error={state.error}
        hint="The code is on your invite or the event badge. Joining again with the same code changes nothing."
      >
        <Input
          name="code"
          defaultValue={defaultCode}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          required
          placeholder="e.g. EXPO2026"
          className="font-mono tracking-wider uppercase"
        />
      </Field>
      <SubmitButton pending={pending} pendingLabel="Joining…">
        {submitLabel}
      </SubmitButton>
    </form>
  );
}
