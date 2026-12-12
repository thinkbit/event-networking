"use client";

import { useActionState } from "react";
import { Undo2 } from "lucide-react";

import { cancelRequest, type RequestFormState } from "@/app/(app)/requests/actions";
import { FormMessage, SubmitButton } from "@/components/forms/form";
import { useSubmitLock } from "@/components/requests/submit-lock";

const initialState: RequestFormState = {};

/** The sender withdraws a request nobody has answered yet (one click at a time, like Accept and Decline). */
export function CancelRequestButton({ requestId, name }: { requestId: string; name: string }) {
  const [state, formAction, pending] = useActionState(cancelRequest, initialState);
  const onSubmit = useSubmitLock(pending);

  return (
    <form action={formAction} onSubmit={onSubmit} className="space-y-2">
      <input type="hidden" name="requestId" value={requestId} />
      <SubmitButton
        size="sm"
        variant="outline"
        pending={pending}
        pendingLabel="Cancelling…"
        aria-label={pending ? `Cancelling request to ${name}…` : `Cancel request to ${name}`}
        className="h-11 sm:h-8"
      >
        <Undo2 aria-hidden="true" />
        Cancel request
      </SubmitButton>
      <FormMessage error={pending ? null : state.error} />
    </form>
  );
}
