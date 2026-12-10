"use client";

import { useActionState } from "react";
import { Undo2 } from "lucide-react";

import { cancelRequest, type RequestFormState } from "@/app/(app)/requests/actions";
import { Button } from "@/components/ui/button";

const initialState: RequestFormState = {};

/** The sender withdraws a request nobody has answered yet. */
export function CancelRequestButton({ requestId, name }: { requestId: string; name: string }) {
  const [state, formAction, pending] = useActionState(cancelRequest, initialState);

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="requestId" value={requestId} />
      <Button type="submit" size="sm" variant="outline" disabled={pending} aria-label={`Cancel the request to ${name}`}>
        <Undo2 aria-hidden="true" />
        {pending ? "Cancelling…" : "Cancel request"}
      </Button>
      <p aria-live="polite" className="text-sm text-destructive">
        {state.error}
      </p>
    </form>
  );
}
