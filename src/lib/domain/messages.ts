/**
 * Messaging (NET-07-1). Pure functions, no I/O.
 *
 * WHO may message whom is decided by the database: networking.send_message() needs a non-cancelled
 * meeting between the two attendees and no block (NW003 otherwise), and RLS lets only the two people
 * read a thread. This file holds the input rules (1 to 1,000 characters, plain text), the polling
 * budget, and the shaping of rows for the screens.
 */
import { z } from "zod";

import { errorMessage } from "./errors";
import { charLength, normalizeNewlines } from "./profile-input";
import { DEFAULT_TIME_ZONE } from "./slots";

/** Same limit as the CHECK constraint networking.messages.messages_body_length. */
export const MESSAGE_MAX_LENGTH = 1000;

/**
 * How often an open thread asks for new messages. A message must show up for the other person within
 * 5 seconds: the wait (3 s) plus one request leaves the rest of the budget for the network.
 */
export const POLL_INTERVAL_MS = 3000;
export const MESSAGE_DELIVERY_BUDGET_MS = 5000;

/** The newest messages a thread screen loads (a thread of an event is short). */
export const THREAD_MESSAGE_LIMIT = 200;

/** Never even normalize something absurd (a pasted file); far above the real limit. */
const RAW_INPUT_LIMIT = 20_000;

// NUL (Postgres cannot store it) and control characters except tab and newline.
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Line breaks as LF, control characters removed, surrounding whitespace trimmed. */
export function normalizeMessageBody(raw: string): string {
  return normalizeNewlines(raw).replace(CONTROL_CHARS, "").trim();
}

/** Characters as the database counts them (code points). */
export function messageLength(body: string): number {
  return charLength(body);
}

export const messageBodySchema = z
  .string({ error: "Write a message first." })
  .max(RAW_INPUT_LIMIT, { error: `Messages can be up to ${MESSAGE_MAX_LENGTH.toLocaleString("en-PH")} characters.` })
  .transform(normalizeMessageBody)
  .pipe(
    z
      .string()
      .refine((body) => body.length > 0, { error: "Write a message first." })
      .refine((body) => messageLength(body) <= MESSAGE_MAX_LENGTH, {
        error: `Messages can be up to ${MESSAGE_MAX_LENGTH.toLocaleString("en-PH")} characters.`,
      }),
  );

/** Input of the send server action. The sender is never posted: it is the signed-in attendee. */
export const sendMessageInput = z.object({
  eventId: z.uuid(),
  recipientId: z.uuid(),
  body: messageBodySchema,
});
export type SendMessageInput = z.infer<typeof sendMessageInput>;

/** Input of the poll / open-thread server action. */
export const threadInput = z.object({
  eventId: z.uuid(),
  otherId: z.uuid(),
  markRead: z.boolean().default(false),
});
export type ThreadInput = z.infer<typeof threadInput>;

/** User-facing text for a failed send. Never passes database text through. */
export function sendErrorMessage(error: { code?: string | null } | null | undefined): string {
  if (error?.code === "23514") return `Messages can be 1 to ${MESSAGE_MAX_LENGTH.toLocaleString("en-PH")} characters.`;
  if (error?.code === "NW003" || error?.code === "42501") {
    return "You can message this person once you have a meeting with them that is not cancelled.";
  }
  return errorMessage(error);
}

// ---- Shapes for the screens -----------------------------------------------------------------

export type ChatMessage = {
  id: string;
  senderId: string;
  recipientId: string;
  body: string;
  createdAt: string;
  readAt: string | null;
};

export type MessageRow = {
  id: string;
  sender_attendee_id: string;
  recipient_attendee_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
};

export function toChatMessage(row: MessageRow): ChatMessage {
  return {
    id: row.id,
    senderId: row.sender_attendee_id,
    recipientId: row.recipient_attendee_id,
    body: row.body,
    createdAt: row.created_at,
    readAt: row.read_at,
  };
}

export type Thread = {
  otherId: string;
  name: string;
  company: string | null;
  jobTitle: string | null;
  photoPath: string | null;
  /** Null until the first message. */
  lastBody: string | null;
  lastFromMe: boolean;
  lastAt: string | null;
  unreadCount: number;
  canSend: boolean;
};

export type ThreadRow = {
  other_attendee_id: string;
  name: string;
  company: string | null;
  job_title: string | null;
  photo_path: string | null;
  last_body: string | null;
  last_from_me: boolean | null;
  last_at: string | null;
  unread_count: number;
  can_send: boolean;
};

export function toThread(row: ThreadRow): Thread {
  return {
    otherId: row.other_attendee_id,
    name: row.name,
    company: row.company,
    jobTitle: row.job_title,
    photoPath: row.photo_path,
    lastBody: row.last_body,
    lastFromMe: row.last_from_me === true,
    lastAt: row.last_at,
    unreadCount: row.unread_count,
    canSend: row.can_send,
  };
}

const time = (value: string): number => {
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? 0 : ms;
};

/**
 * Adds `incoming` to `current` without ever dropping a message: one entry per id (the incoming copy
 * wins, so a message turns "read" when the other person opens it), oldest first, ties by id. Used
 * for polling, where a slow response can arrive after a newer one.
 */
export function mergeMessages(current: readonly ChatMessage[], incoming: readonly ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const message of current) byId.set(message.id, message);
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => time(a.createdAt) - time(b.createdAt) || a.id.localeCompare(b.id));
}

/** Messages addressed to `meId` that they have not opened. */
export function countUnread(messages: readonly ChatMessage[], meId: string): number {
  return messages.filter((m) => m.recipientId === meId && m.readAt === null).length;
}

/** Newest message first; people with no message yet come last, by name. */
export function sortThreads<T extends Pick<Thread, "name" | "lastAt" | "otherId">>(threads: readonly T[]): T[] {
  return [...threads].sort((a, b) => {
    if (a.lastAt && b.lastAt) {
      const diff = time(b.lastAt) - time(a.lastAt);
      if (diff !== 0) return diff;
    } else if (a.lastAt || b.lastAt) {
      return a.lastAt ? -1 : 1;
    }
    return a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.otherId.localeCompare(b.otherId);
  });
}

export function totalUnread(threads: readonly Pick<Thread, "unreadCount">[]): number {
  return threads.reduce((sum, t) => sum + t.unreadCount, 0);
}

/** Badge text: "3", and "99+" beyond 99. */
export function formatUnreadCount(count: number): string {
  return count > 99 ? "99+" : String(count);
}

/** Screen-reader text for an unread badge. */
export function unreadLabel(count: number): string {
  return `${count} unread ${count === 1 ? "message" : "messages"}`;
}

/** One line of a message for the thread list: whitespace collapsed, cut at `max` characters, "You: " for your own. */
export function previewText(body: string, fromMe: boolean, max = 80): string {
  const flat = body.replace(/\s+/g, " ").trim();
  const chars = [...flat];
  const cut = chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : flat;
  return fromMe ? `You: ${cut}` : cut;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string, kind: "time" | "date"): Intl.DateTimeFormat {
  const key = `${timeZone}|${kind}`;
  let f = formatters.get(key);
  if (!f) {
    f =
      kind === "time"
        ? new Intl.DateTimeFormat("en-PH", { timeZone, hour: "numeric", minute: "2-digit", hour12: true })
        : new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    formatters.set(key, f);
  }
  return f;
}

const MONTH_DAY = new Map<string, Intl.DateTimeFormat>();
function monthDay(timeZone: string): Intl.DateTimeFormat {
  let f = MONTH_DAY.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-PH", { timeZone, month: "short", day: "numeric" });
    MONTH_DAY.set(timeZone, f);
  }
  return f;
}

/**
 * "10:42 am" for today in the event's time zone, "Dec 9, 10:42 am" for another day. Empty text when
 * the date cannot be read.
 */
export function formatMessageTime(iso: string, now: Date, timeZone: string = DEFAULT_TIME_ZONE): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const clock = formatter(timeZone, "time").format(at);
  return formatter(timeZone, "date").format(at) === formatter(timeZone, "date").format(now)
    ? clock
    : `${monthDay(timeZone).format(at)}, ${clock}`;
}

/**
 * The accessible name of a thread in the Messages list (NET-07-4): "Sample Attendee 02, 1 unread
 * message, open conversation", with "closed" when no message can be sent any more (the meeting was
 * cancelled; the history stays readable). Set as one string so screen readers get no stray pauses.
 */
export function threadLinkLabel(name: string, unreadCount: number, canSend = true): string {
  const unread = unreadCount > 0 ? `, ${unreadLabel(unreadCount)}` : "";
  return `${name}${unread}${canSend ? "" : ", closed"}, open conversation`;
}

/** What a screen reader hears after a message is sent from the open conversation. */
export const MESSAGE_SENT_ANNOUNCEMENT = "Message sent.";

/**
 * What a screen reader hears when a poll brings new messages from the other person (NET-07-4): their
 * name and the text, or how many arrived and the latest text. Null when nothing new came from them:
 * my own messages, messages already on screen and "Read" changes are not announced.
 */
export function newMessagesAnnouncement(
  before: readonly ChatMessage[],
  after: readonly ChatMessage[],
  meId: string,
  otherName: string,
): string | null {
  const shown = new Set(before.map((m) => m.id));
  const fresh = after.filter((m) => !shown.has(m.id) && m.senderId !== meId);
  if (fresh.length === 0) return null;
  const latest = fresh[fresh.length - 1].body.replace(/\s+/g, " ").trim();
  return fresh.length === 1 ? `${otherName}: ${latest}` : `${fresh.length} new messages from ${otherName}. Latest: ${latest}`;
}
