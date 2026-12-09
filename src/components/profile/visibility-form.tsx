"use client";

import { useActionState, useState } from "react";

import { saveVisibility, type VisibilityFormState } from "@/app/(app)/profile/actions";
import { Button } from "@/components/ui/button";
import { VISIBILITY_OPTIONS } from "@/lib/domain/directory";
import type { Visibility } from "@/lib/supabase/types";

const initialState: VisibilityFormState = {};

/** Who can find this attendee in the directory (everyone, only matches, or hidden). */
export function VisibilityForm({ attendeeId, initial }: { attendeeId: string; initial: Visibility }) {
  const [state, formAction, pending] = useActionState(saveVisibility, initialState);
  const [value, setValue] = useState<Visibility>(initial);

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="attendeeId" value={attendeeId} />
      <fieldset className="space-y-2">
        <legend className="sr-only">Who can see my profile</legend>
        {VISIBILITY_OPTIONS.map((option) => (
          <label
            key={option.value}
            className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-[:checked]:border-brand has-[:checked]:bg-accent has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50"
          >
            <input
              type="radio"
              name="visibility"
              value={option.value}
              checked={value === option.value}
              onChange={() => setValue(option.value)}
              className="mt-1 accent-(--brand)"
            />
            <span className="space-y-0.5">
              <span className="block text-sm font-medium">{option.label}</span>
              <span className="block text-xs text-muted-foreground">{option.description}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save visibility"}
        </Button>
        <div aria-live="polite" className="text-sm">
          {state.ok && !pending && <span className="text-brand">Visibility saved.</span>}
          {state.error && <span className="text-destructive">{state.error}</span>}
        </div>
      </div>
    </form>
  );
}
