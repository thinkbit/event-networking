"use client";

import { useActionState, useState, useTransition } from "react";
import { Check, Copy, RefreshCw } from "lucide-react";

import { regenerateJoinCode, type JoinCodeState } from "@/app/(app)/organize/attendees/actions";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormMessage } from "@/components/forms/form";
import { Button } from "@/components/ui/button";
import type { EventStatus, JoinMode } from "@/lib/supabase/types";

type JoinCodeCardProps = {
  eventId: string;
  eventName: string;
  joinCode: string;
  joinMode: JoinMode;
  status: EventStatus;
  /** Owners and admins may regenerate the code. */
  canRegenerate: boolean;
};

const initialState: JoinCodeState = {};

/** The event's join code and invite link, with copy buttons and (owner/admin) regenerate. */
export function JoinCodeCard({ eventId, eventName, joinCode, joinMode, status, canRegenerate }: JoinCodeCardProps) {
  const [state, formAction, pending] = useActionState(regenerateJoinCode, initialState);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [, startTransition] = useTransition();
  const code = state.code ?? joinCode;
  const path = `/join/${code}`;

  function regenerate() {
    const data = new FormData();
    data.set("eventId", eventId);
    startTransition(() => formAction(data));
  }

  async function copy(kind: "code" | "link") {
    const value = kind === "code" ? code : `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(value);
      setCopyFailed(false);
      setCopied(kind);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
      setCopyFailed(true);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-mono text-2xl font-semibold tracking-[0.2em]">
          <span className="sr-only">Join code: {code.split("").join(" ")}</span>
          <span aria-hidden="true">{code}</span>
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => copy("code")}>
          {copied === "code" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied === "code" ? "Copied" : "Copy code"}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Invite link:</span>
        <code className="rounded bg-muted px-1.5 py-0.5 text-xs break-all">{path}</code>
        <Button type="button" variant="outline" size="sm" onClick={() => copy("link")}>
          {copied === "link" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied === "link" ? "Copied" : "Copy link"}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {joinMode === "invite"
          ? "Invite-only: only emails on the invite list can join with this code."
          : "Open: anyone with this code can join."}{" "}
        {status === "draft" && "Attendees can join once the event is open."}
        {status === "closed" && "The event is closed, so nobody can join."}
      </p>
      <p role="status" aria-live="polite" className="sr-only">
        {copied ? `${copied === "code" ? "Join code" : "Invite link"} copied` : ""}
      </p>
      {copyFailed && (
        <p role="alert" className="text-sm text-destructive">
          Could not copy automatically. Select the code and copy it by hand.
        </p>
      )}

      {canRegenerate && (
        <div className="space-y-2">
          <ConfirmDialog
            trigger={
              <Button type="button" variant="outline" size="sm" disabled={pending}>
                <RefreshCw aria-hidden="true" className={pending ? "animate-spin motion-reduce:animate-none" : undefined} />
                {pending ? "Regenerating…" : "Regenerate code"}
              </Button>
            }
            title="Make a new join code?"
            description={`The current code and invite links for "${eventName}" stop working. Share the new one with your attendees.`}
            confirmLabel="Make new code"
            pendingLabel="Regenerating…"
            pending={pending}
            onConfirm={regenerate}
          />
          <FormMessage error={state.error} success={state.ok ? "New code ready. The old code no longer works." : null} />
        </div>
      )}
    </div>
  );
}
