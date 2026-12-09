"use client";

import { useActionState, useState } from "react";
import { Check, Copy, RefreshCw } from "lucide-react";

import { regenerateJoinCode, type JoinCodeState } from "@/app/(app)/organize/attendees/actions";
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
  const code = state.code ?? joinCode;
  const path = `/join/${code}`;

  async function copy(kind: "code" | "link") {
    const value = kind === "code" ? code : `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-mono text-2xl font-semibold tracking-[0.2em]" aria-label={`Join code ${code.split("").join(" ")}`}>
          {code}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => copy("code")} aria-label="Copy join code">
          {copied === "code" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          <span>{copied === "code" ? "Copied" : "Copy"}</span>
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Invite link:</span>
        <code className="rounded bg-muted px-1.5 py-0.5 text-xs break-all">{path}</code>
        <Button type="button" variant="ghost" size="sm" onClick={() => copy("link")} aria-label="Copy invite link">
          {copied === "link" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          <span className="hidden sm:inline">{copied === "link" ? "Copied" : "Copy link"}</span>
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

      {canRegenerate && (
        <form
          action={formAction}
          onSubmit={(e) => {
            if (!window.confirm(`Make a new join code for "${eventName}"? The current code and invite links stop working.`)) {
              e.preventDefault();
            }
          }}
          className="space-y-2"
        >
          <input type="hidden" name="eventId" value={eventId} />
          <Button type="submit" variant="outline" size="sm" disabled={pending}>
            <RefreshCw aria-hidden="true" className={pending ? "animate-spin" : undefined} />
            {pending ? "Regenerating…" : "Regenerate code"}
          </Button>
          {state.ok && (
            <p role="status" className="text-sm text-muted-foreground">
              New code ready. The old code no longer works.
            </p>
          )}
          {state.error && (
            <p role="alert" className="text-sm text-destructive">
              {state.error}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
