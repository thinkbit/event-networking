"use client";

import { useActionState } from "react";

import { joinEvent, type JoinState } from "@/app/(app)/event-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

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
      <div className="space-y-1.5">
        <Label htmlFor="join-code">Join code</Label>
        <Input
          id="join-code"
          name="code"
          defaultValue={defaultCode}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          required
          placeholder="e.g. EXPO2026"
          aria-invalid={state.error ? true : undefined}
          aria-describedby={state.error ? "join-code-error" : "join-code-hint"}
          className="font-mono tracking-wider uppercase"
        />
        <p id="join-code-hint" className="text-xs text-muted-foreground">
          The code is on your invite or the event badge. Joining again with the same code changes nothing.
        </p>
      </div>
      {state.error && (
        <p id="join-code-error" role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-full sm:w-auto">
        {pending ? "Joining…" : submitLabel}
      </Button>
    </form>
  );
}
