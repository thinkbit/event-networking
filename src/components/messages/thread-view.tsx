"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Send } from "lucide-react";

import { pollThread, sendMessage } from "@/app/(app)/messages/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  MESSAGE_MAX_LENGTH,
  MESSAGE_SENT_ANNOUNCEMENT,
  POLL_INTERVAL_MS,
  formatMessageTime,
  mergeMessages,
  messageLength,
  newMessagesAnnouncement,
  normalizeMessageBody,
  type ChatMessage,
} from "@/lib/domain/messages";
import { keyboardInset, revealOffset } from "@/lib/keyboard-inset";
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
 * Keeps the composer above the on-screen keyboard (NET-07-4). The composer sticks to the bottom of
 * the screen. Where the browser does not shrink the page for the keyboard (Safari on iOS) it is lifted
 * by the covered part (`--keyboard-inset`, see keyboardInset()). And while the box has focus, the page
 * is scrolled so the conversation area ends just above the keyboard (revealOffset()): the composer is
 * then in its own place under the messages instead of covering them.
 */
function useComposerAboveKeyboard(
  areaRef: React.RefObject<HTMLElement | null>,
  formRef: React.RefObject<HTMLElement | null>,
  boxRef: React.RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    const viewport = window.visualViewport;
    const covered = () =>
      viewport
        ? keyboardInset({
            layoutHeight: window.innerHeight,
            visualHeight: viewport.height,
            visualOffsetTop: viewport.offsetTop,
            scale: viewport.scale,
          })
        : 0;
    const update = (reveal: boolean) => {
      const inset = covered();
      formRef.current?.style.setProperty("--keyboard-inset", `${inset}px`);
      const area = areaRef.current;
      if (!reveal || !area || !boxRef.current || document.activeElement !== boxRef.current) return;
      const offset = revealOffset(area.getBoundingClientRect().bottom, window.innerHeight, inset);
      if (offset > 0) window.scrollBy({ top: offset, behavior: "instant" });
    };
    const onResize = () => update(true); // the keyboard opened or closed
    const onScroll = () => update(false); // Safari moved the visible part: only the lift changes
    const onFocus = (e: FocusEvent) => {
      if (e.target === boxRef.current) update(true);
    };
    update(false);
    viewport?.addEventListener("resize", onResize);
    viewport?.addEventListener("scroll", onScroll);
    window.addEventListener("resize", onResize);
    document.addEventListener("focusin", onFocus);
    return () => {
      viewport?.removeEventListener("resize", onResize);
      viewport?.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("focusin", onFocus);
    };
  }, [areaRef, formRef, boxRef]);
}

/**
 * One conversation. New messages arrive by polling every POLL_INTERVAL_MS while the tab is visible
 * (so within 5 seconds); each poll also marks what the other person sent as read. Message text is
 * rendered as plain text by React (never as HTML).
 *
 * Screen readers (NET-07-4): one polite status region says "<name>: <text>" when a message arrives
 * and "Message sent." after sending; focus never moves for either. The log itself is not live, so
 * nothing is read twice and "Read" changes stay quiet. On a phone the composer sticks to the bottom
 * of the screen, above the keyboard, with Send beside the box.
 */
export function ThreadView({ eventId, meId, otherId, otherName, timeZone, initialMessages, initialCanSend }: Props) {
  const [messages, setMessages] = useState(initialMessages);
  const [canSend, setCanSend] = useState(initialCanSend);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState<{ id: number; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const inFlight = useRef(false);
  const areaRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);
  // The messages on screen, for polls and sends that finish in any order (before React re-renders).
  const shown = useRef(initialMessages);

  useComposerAboveKeyboard(areaRef, formRef, boxRef);

  const announce = useCallback((text: string) => {
    // A new child element each time, so the same text twice ("ok", "ok") is read twice.
    setAnnouncement((current) => ({ id: (current?.id ?? 0) + 1, text }));
  }, []);

  /** Adds messages to the screen; returns the list before and after, to tell what is new. */
  const show = useCallback((incoming: readonly ChatMessage[]) => {
    const before = shown.current;
    const after = mergeMessages(before, incoming);
    shown.current = after;
    setMessages(after);
    return { before, after };
  }, []);

  const poll = useCallback(async () => {
    if (inFlight.current || document.visibilityState !== "visible") return;
    inFlight.current = true;
    try {
      const result = await pollThread({ eventId, otherId, markRead: true });
      if (result.ok) {
        const { before, after } = show(result.messages);
        setCanSend(result.canSend);
        const text = newMessagesAnnouncement(before, after, meId, otherName);
        if (text) announce(text);
      }
    } catch {
      // Offline or a deploy in progress: try again on the next tick.
    } finally {
      inFlight.current = false;
    }
  }, [eventId, otherId, meId, otherName, show, announce]);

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
        const { before, after } = show(result.messages);
        setCanSend(result.canSend);
        // The answer can also hold a reply that arrived meanwhile: read that out too.
        const reply = newMessagesAnnouncement(before, after, meId, otherName);
        announce(reply ? `${MESSAGE_SENT_ANNOUNCEMENT} ${reply}` : MESSAGE_SENT_ANNOUNCEMENT);
        // Pressing Send moved focus to the button, which is disabled while sending: put focus back in
        // the box so the next message can be typed at once. Focus that went somewhere else stays there.
        const active = document.activeElement;
        if (!active || active === document.body || formRef.current?.contains(active)) boxRef.current?.focus();
      } else {
        setError(result.error); // the draft stays, so nothing typed is lost
      }
    });
  }

  const now = new Date();

  return (
    <div ref={areaRef} className="flex flex-col gap-3">
      <div
        ref={logRef}
        role="log"
        aria-live="off"
        aria-label={`Conversation with ${otherName}`}
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="flex h-[50dvh] min-h-48 flex-col gap-2 overflow-y-auto rounded-xl border bg-card p-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:h-[55dvh] sm:min-h-64 sm:p-4"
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

      <p data-slot="thread-announcer" role="status" aria-live="polite" className="sr-only">
        {announcement && <span key={announcement.id}>{announcement.text}</span>}
      </p>

      {canSend ? (
        <form
          ref={formRef}
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          data-slot="message-composer"
          className="sticky bottom-[var(--keyboard-inset,0px)] z-10 -mx-1 space-y-1.5 bg-background px-1 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
        >
          <Label htmlFor="message-body" className="sr-only">
            Message to {otherName}
          </Label>
          <div className="flex items-end gap-2">
            <Textarea
              ref={boxRef}
              id="message-body"
              name="body"
              rows={1}
              className="max-h-32 min-h-11 resize-none sm:max-h-40 sm:min-h-20"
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
            <Button type="submit" disabled={!canSubmit} className="h-11 shrink-0 sm:h-9">
              <Send aria-hidden="true" />
              {pending ? "Sending…" : "Send"}
            </Button>
          </div>
          <p id="message-help" className={cn("text-xs", tooLong ? "text-destructive" : "text-muted-foreground")}>
            {tooLong ? (
              `${(length - MESSAGE_MAX_LENGTH).toLocaleString("en-PH")} characters over the limit of ${MESSAGE_MAX_LENGTH.toLocaleString("en-PH")}`
            ) : (
              <>
                {`${length.toLocaleString("en-PH")} / ${MESSAGE_MAX_LENGTH.toLocaleString("en-PH")} characters`}
                <span className="hidden sm:inline"> · Ctrl+Enter to send (⌘+Enter on a Mac)</span>
              </>
            )}
          </p>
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
