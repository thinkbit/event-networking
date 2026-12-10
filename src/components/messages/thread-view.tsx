"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Send } from "lucide-react";

import { pollThread, sendMessage } from "@/app/(app)/messages/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  MESSAGE_MAX_LENGTH,
  POLL_INTERVAL_MS,
  formatMessageTime,
  mergeMessages,
  messageLength,
  normalizeMessageBody,
  type ChatMessage,
} from "@/lib/domain/messages";
import { cn } from "@/lib/utils";

type Props = {
  eventId: string;
  /** The signed-in attendee's id in this event (used only to tell my messages from theirs). */
  meId: string;
  otherId: string;
  otherName: string;
  timeZone: string;
  initialMessages: ChatMessage[];
  initialCanSend: boolean;
};

/**
 * One conversation. New messages arrive by polling every POLL_INTERVAL_MS while the tab is visible
 * (so within 5 seconds); each poll also marks what the other person sent as read. Message text is
 * rendered as plain text by React (never as HTML).
 */
export function ThreadView({ eventId, meId, otherId, otherName, timeZone, initialMessages, initialCanSend }: Props) {
  const [messages, setMessages] = useState(initialMessages);
  const [canSend, setCanSend] = useState(initialCanSend);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inFlight = useRef(false);
  const logRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const poll = useCallback(async () => {
    if (inFlight.current || document.visibilityState !== "visible") return;
    inFlight.current = true;
    try {
      const result = await pollThread({ eventId, otherId, markRead: true });
      if (result.ok) {
        setMessages((current) => mergeMessages(current, result.messages));
        setCanSend(result.canSend);
      }
    } catch {
      // Offline or a deploy in progress: try again on the next tick.
    } finally {
      inFlight.current = false;
    }
  }, [eventId, otherId]);

  useEffect(() => {
    const first = window.setTimeout(() => void poll(), 0); // opening the thread marks it read right away
    const timer = window.setInterval(() => void poll(), POLL_INTERVAL_MS);
    const onVisible = () => void poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [poll]);

  // Keep the newest message in view, unless the reader scrolled up.
  useEffect(() => {
    const log = logRef.current;
    if (log && stickToBottom.current) log.scrollTop = log.scrollHeight;
  }, [messages]);

  const length = messageLength(normalizeMessageBody(draft));
  const tooLong = length > MESSAGE_MAX_LENGTH;
  const canSubmit = canSend && !pending && length > 0 && !tooLong;

  function submit() {
    if (!canSubmit) return;
    setError(null);
    startTransition(async () => {
      const result = await sendMessage({ eventId, recipientId: otherId, body: draft });
      if (result.ok) {
        stickToBottom.current = true;
        setDraft("");
        setMessages((current) => mergeMessages(current, result.messages));
        setCanSend(result.canSend);
      } else {
        setError(result.error); // the draft stays, so nothing typed is lost
      }
    });
  }

  const now = new Date();

  return (
    <div className="flex flex-col gap-4">
      <div
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label={`Conversation with ${otherName}`}
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="flex h-[55dvh] min-h-64 flex-col gap-2 overflow-y-auto rounded-xl border bg-card p-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:p-4"
      >
        {messages.length === 0 ? (
          <p className="m-auto text-center text-sm text-muted-foreground">No messages yet. Say hello to {otherName}.</p>
        ) : (
          messages.map((m) => {
            const mine = m.senderId === meId;
            return (
              <div key={m.id} className={cn("flex max-w-[85%] flex-col gap-0.5", mine ? "items-end self-end" : "items-start self-start")}>
                <p
                  className={cn(
                    "rounded-2xl px-3 py-2 text-sm break-words whitespace-pre-wrap",
                    mine ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-muted text-foreground",
                  )}
                >
                  <span className="sr-only">{mine ? "You: " : `${otherName}: `}</span>
                  {m.body}
                </p>
                <p className="px-1 text-xs text-muted-foreground">
                  {formatMessageTime(m.createdAt, now, timeZone)}
                  {mine && m.readAt ? " · Read" : ""}
                </p>
              </div>
            );
          })
        )}
      </div>

      {canSend ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="space-y-2"
        >
          <Label htmlFor="message-body" className="sr-only">
            Message to {otherName}
          </Label>
          <Textarea
            id="message-body"
            name="body"
            rows={3}
            className="max-h-40 resize-none"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={`Write to ${otherName}`}
            aria-invalid={tooLong || undefined}
            aria-describedby="message-help"
            autoComplete="off"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p id="message-help" className={cn("text-xs", tooLong ? "text-destructive" : "text-muted-foreground")}>
              {tooLong
                ? `${(length - MESSAGE_MAX_LENGTH).toLocaleString("en-PH")} over the limit`
                : `${length.toLocaleString("en-PH")} / ${MESSAGE_MAX_LENGTH.toLocaleString("en-PH")} · Ctrl+Enter to send`}
            </p>
            <Button type="submit" disabled={!canSubmit}>
              <Send aria-hidden="true" />
              {pending ? "Sending…" : "Send"}
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </form>
      ) : (
        <p className="rounded-xl border bg-muted/40 p-4 text-sm text-muted-foreground">
          This conversation is closed. You can message {otherName} again when you have a meeting with them that is not
          cancelled.
        </p>
      )}
    </div>
  );
}
