/**
 * Meeting requests (NET-06-1): input rules, the "pick a free slot" list and how requests are sorted
 * into Inbox and Sent. Pure functions, no I/O. The database is the authority for everything that
 * matters (group rules, blocks, double-booking, NW001-NW006); these rules only give fast, clear
 * feedback before and after the call. The message limit mirrors the table check
 * meeting_requests_message_length.
 */
import { z } from "zod";

import type { MeetingRequestStatus } from "@/lib/supabase/types";
import { errorMessage } from "./errors";
import { DEFAULT_TIME_ZONE, formatSlotLabel, localDay, type TimeRange } from "./slots";

export const REQUEST_MESSAGE_MAX = 300;

// ---------------------------------------------------------------------------------------------
// Server-side input validation
// ---------------------------------------------------------------------------------------------

const idSchema = z.uuid("That link is not valid. Go back and try again.");

/** What the "Request a meeting" form posts. A blank message is stored as null. */
export const sendRequestInput = z.object({
  toAttendeeId: idSchema,
  slotId: z.uuid("Pick a time slot."),
  message: z
    .string()
    .trim()
    .max(REQUEST_MESSAGE_MAX, `Keep the message to ${REQUEST_MESSAGE_MAX} characters or fewer.`)
    .transform((value) => (value === "" ? null : value)),
});

export type SendRequestInput = z.infer<typeof sendRequestInput>;

/** Accept and decline post only the request id. */
export const answerRequestInput = z.object({ requestId: idSchema });

/** Characters left in the message box (negative when over the limit). Counts like the database (code points). */
export function messageCharsLeft(message: string): number {
  return REQUEST_MESSAGE_MAX - [...message.trim()].length;
}

/** Message for a failed send, accept or decline. Business codes map through errorMessage(). */
export function requestErrorMessage(error: { code?: string | null } | null | undefined): string {
  switch (error?.code) {
    case "23505":
      return "You already asked this person for that time. Wait for their answer or pick another slot.";
    case "22023":
    case "23514":
      return `Keep the message to ${REQUEST_MESSAGE_MAX} characters or fewer.`;
    case "23503":
      return errorMessage({ code: "NW005" });
    default:
      return errorMessage(error);
  }
}

// ---------------------------------------------------------------------------------------------
// Free slots
// ---------------------------------------------------------------------------------------------

export type SlotOption = { id: string; startsAt: string; endsAt: string };

export type SlotDay = { day: string; label: string; slots: Array<SlotOption & { label: string }> };

const range = (slot: SlotOption): TimeRange => ({ startsAt: new Date(slot.startsAt), endsAt: new Date(slot.endsAt) });

/**
 * Slots worth offering: not busy for either person, not already requested between the two of them,
 * and not over yet. Only a convenience: accept_meeting_request() re-checks everything.
 */
export function freeSlots(
  slots: readonly SlotOption[],
  options: { busyIds: Iterable<string>; requestedIds?: Iterable<string>; now?: Date },
): SlotOption[] {
  const taken = new Set([...options.busyIds, ...(options.requestedIds ?? [])]);
  const now = options.now?.getTime() ?? Number.NEGATIVE_INFINITY;
  return slots
    .filter((slot) => !taken.has(slot.id) && range(slot).endsAt.getTime() > now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id));
}

/** "Thu 10 Dec" for a YYYY-MM-DD day (a calendar date has no time zone). */
export function formatDayLabel(day: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(
    new Date(`${day}T00:00:00Z`),
  );
}

/** Groups slots by local day in the event time zone, each slot with its "09:00–09:15" label. */
export function groupSlotsByDay(slots: readonly SlotOption[], timeZone: string = DEFAULT_TIME_ZONE): SlotDay[] {
  const days = new Map<string, SlotDay>();
  for (const slot of slots) {
    const day = localDay(new Date(slot.startsAt), timeZone);
    const group = days.get(day) ?? { day, label: formatDayLabel(day), slots: [] };
    group.slots.push({ ...slot, label: formatSlotLabel(range(slot), timeZone) });
    days.set(day, group);
  }
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
}

// ---------------------------------------------------------------------------------------------
// Inbox and Sent
// ---------------------------------------------------------------------------------------------

export type RequestRecord = {
  id: string;
  fromAttendeeId: string;
  toAttendeeId: string;
  slotId: string;
  message: string | null;
  status: MeetingRequestStatus;
  createdAt: string;
};

export type RequestView = RequestRecord & {
  /** The other person, from the caller's point of view. */
  otherId: string;
  otherName: string;
  direction: "received" | "sent";
  startsAt: string;
  endsAt: string;
  /** Table or room of the meeting an accepted request created. */
  locationName: string | null;
};

export const REQUEST_STATUS_LABELS: Record<MeetingRequestStatus, string> = {
  pending: "Pending",
  accepted: "Accepted",
  declined: "Declined",
  cancelled: "Cancelled",
  expired: "Expired",
};

/** Only the receiver of a pending request can accept or decline it. */
export function canAnswer(request: Pick<RequestView, "direction" | "status">): boolean {
  return request.direction === "received" && request.status === "pending";
}

/** Pending first (soonest slot first), then answered ones, newest slot first. */
export function sortRequests<T extends Pick<RequestView, "status" | "startsAt" | "createdAt">>(requests: readonly T[]): T[] {
  return [...requests].sort((a, b) => {
    const aPending = a.status === "pending";
    const bPending = b.status === "pending";
    if (aPending !== bPending) return aPending ? -1 : 1;
    const bySlot = a.startsAt.localeCompare(b.startsAt);
    if (bySlot !== 0) return aPending ? bySlot : -bySlot;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

/** Splits the caller's requests into the ones they received and the ones they sent. */
export function splitRequests<T extends Pick<RequestView, "direction" | "status" | "startsAt" | "createdAt">>(
  requests: readonly T[],
): { inbox: T[]; sent: T[]; pendingInbox: number } {
  const inbox = sortRequests(requests.filter((r) => r.direction === "received"));
  const sent = sortRequests(requests.filter((r) => r.direction === "sent"));
  return { inbox, sent, pendingInbox: inbox.filter((r) => r.status === "pending").length };
}

/** "Thu 10 Dec, 09:00–09:15" in the event time zone. */
export function requestTimeLabel(request: Pick<RequestView, "startsAt" | "endsAt">, timeZone: string = DEFAULT_TIME_ZONE): string {
  const start = new Date(request.startsAt);
  const day = formatDayLabel(localDay(start, timeZone));
  return `${day}, ${formatSlotLabel({ startsAt: start, endsAt: new Date(request.endsAt) }, timeZone)}`;
}
