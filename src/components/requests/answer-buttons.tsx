"use client";

import { useActionState, useState } from "react";
import { Check, X } from "lucide-react";

import { acceptRequest, declineRequest, type RequestFormState } from "@/app/(app)/requests/actions";
import { FormMessage, SubmitButton } from "@/components/forms/form";
import { useSubmitLock } from "@/components/requests/submit-lock";

const initialState: RequestFormState = {};

/**
 * Accept and Decline for a pending request you received. The database books the table on accept.
 *
 * NET-06-4: while either one runs, both buttons are disabled and the one that was used shows a
 * spinner and "Accepting…" / "Declining…"; a shared submit lock also refuses a second click that
 * arrives before React has disabled them, so a double click never sends two answers.
 */
export function AnswerButtons({ requestId, name }: { requestId: string; name: string }) {
  const [acceptState, accept, accepting] = useActionState(acceptRequest, initialState);
  const [declineState, decline, declining] = useActionState(declineRequest, initialState);
  const busy = accepting || declining;
  const onSubmit = useSubmitLock(busy);
  const [last, setLast] = useState<"accept" | "decline" | null>(null);
  const error = busy ? null : last === "decline" ? declineState.error : acceptState.error;

  function submitWith(which: "accept" | "decline") {
    return (event: React.FormEvent<HTMLFormElement>) => {
      onSubmit(event);
      if (!event.defaultPrevented) setLast(which);
    };
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <form action={accept} onSubmit={submitWith("accept")}>
          <input type="hidden" name="requestId" value={requestId} />
          <SubmitButton
            size="sm"
            pending={accepting}
            pendingLabel="Accepting…"
            disabled={busy}
            aria-label={accepting ? `Accepting the request from ${name}…` : `Accept the request from ${name}`}
            className="h-11 sm:h-8"
          >
            <Check aria-hidden="true" />
            Accept
          </SubmitButton>
        </form>
        <form action={decline} onSubmit={submitWith("decline")}>
          <input type="hidden" name="requestId" value={requestId} />
          <SubmitButton
            size="sm"
            variant="outline"
            pending={declining}
            pendingLabel="Declining…"
            disabled={busy}
            aria-label={declining ? `Declining the request from ${name}…` : `Decline the request from ${name}`}
            className="h-11 sm:h-8"
          >
            <X aria-hidden="true" />
            Decline
          </SubmitButton>
        </form>
      </div>
      <FormMessage error={error} />
    </div>
  );
}
