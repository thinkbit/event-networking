"use client";

import { useActionState } from "react";
import { Check, X } from "lucide-react";

import { acceptRequest, declineRequest, type RequestFormState } from "@/app/(app)/requests/actions";
import { Button } from "@/components/ui/button";

const initialState: RequestFormState = {};

/** Accept and Decline for a pending request you received. The database books the table on accept. */
export function AnswerButtons({ requestId, name }: { requestId: string; name: string }) {
  const [acceptState, accept, accepting] = useActionState(acceptRequest, initialState);
  const [declineState, decline, declining] = useActionState(declineRequest, initialState);
  const error = acceptState.error ?? declineState.error;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <form action={accept}>
          <input type="hidden" name="requestId" value={requestId} />
          <Button type="submit" size="sm" disabled={accepting || declining} aria-label={`Accept the request from ${name}`}>
            <Check aria-hidden="true" />
            {accepting ? "Accepting…" : "Accept"}
          </Button>
        </form>
        <form action={decline}>
          <input type="hidden" name="requestId" value={requestId} />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={accepting || declining}
            aria-label={`Decline the request from ${name}`}
          >
            <X aria-hidden="true" />
            {declining ? "Declining…" : "Decline"}
          </Button>
        </form>
      </div>
      <p aria-live="polite" className="text-sm text-destructive">
        {error}
      </p>
    </div>
  );
}
