/**
 * Meeting requests (NET-06-1): input rules, the "pick a free slot" list and how requests are sorted
 * into Inbox and Sent. Pure functions, no I/O. The database is the authority for everything that
 * matters (group rules, blocks, double-booking, NW001-NW006); these rules only give fast, clear
 * feedback before and after the call. The message limit mirrors the table check
 * meeting_requests_message_length.
 */
import { z } from "zod";

import type { MeetingRequestStatus, MeetingStatus } from "@/lib/supabase/types";
import { errorMessage } from "./errors";
import { formatTimeRange } from "./meeting-time";
import { limitMessage, type RequestLimits } from "./request-limits";
import { DEFAULT_TIME_ZONE, localDay, type TimeRange } from "./slots";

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

/** "Propose a new time" posts the meeting, the new slot and an optional message. */
export const proposeTimeInput = z.object({
  meetingId: z.uuid("That link is not valid. Go back and try again."),
  slotId: sendRequestInput.shape.slotId,
  message: sendRequestInput.shape.message,
});

/** Cancelling a meeting posts only its id. */
export const cancelMeetingInput = z.object({ meetingId: z.uuid("That link is not valid. Go back and try again.") });

/**
 * Text of the `?result=` banner on /requests and /agenda. Only keys the page defines count: a plain
 * `notices[key]` would also answer for inherited names (`?result=__proto__` is an object, which
 * React cannot render, so the page crashed; `?result=constructor` showed an empty banner).
 */
export function noticeFor(notices: Readonly<Record<string, string>>, key: unknown): string | undefined {
  return typeof key === "string" && Object.hasOwn(notices, key) ? notices[key] : undefined;
}

/** Characters left in the message box (negative when over the limit). Counts like the database (code points). */
export function messageCharsLeft(message: string): number {
  return REQUEST_MESSAGE_MAX - [...message.trim()].length;
}

/**
 * Message for a failed send, accept or decline. Business codes map through errorMessage(). Pass the
 * event's request limits to put the number in the NW016 / NW017 messages.
 */
export function requestErrorMessage(
  error: { code?: string | null } | null | undefined,
  limits?: RequestLimits | null,
): string {
  const limited = limitMessage(error?.code, limits);
  if (limited) return limited;
  switch (error?.code) {
    case "23505":
      return "You already asked this person for that time. Wait for their answer or pick another slot.";
    case "22023":
    case "23514":
      return `That time or message is not valid. Messages can have up to ${REQUEST_MESSAGE_MAX} characters.`;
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

/** Groups slots by local day in the event time zone, each slot with its "9:00–9:15 AM" label. */
export function groupSlotsByDay(slots: readonly SlotOption[], timeZone: string = DEFAULT_TIME_ZONE): SlotDay[] {
  const days = new Map<string, SlotDay>();
  for (const slot of slots) {
    const day = localDay(new Date(slot.startsAt), timeZone);
    const group = days.get(day) ?? { day, label: formatDayLabel(day), slots: [] };
    group.slots.push({ ...slot, label: formatTimeRange(slot.startsAt, slot.endsAt, timeZone) });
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
  /** Set when the request proposes a new time for that (already scheduled) meeting. */
  reschedulesMeetingId: string | null;
};

export type RequestView = RequestRecord & {
  /** The other person, from the caller's point of view. */
  otherId: string;
  otherName: string;
  direction: "received" | "sent";
  startsAt: string;
  endsAt: string;
  /** Table or room of the meeting an accepted request created or moved (null once moved again or cancelled). */
  locationName: string | null;
  /** Status of the meeting this request created or proposes to move. */
  meetingStatus: MeetingStatus | null;
  /** An accepted request whose meeting now sits in another slot. */
  meetingMoved: boolean;
  /** For a proposal: when the meeting is now (the proposal asks to move it from there). */
  currentStartsAt: string | null;
  currentEndsAt: string | null;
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

/** The sender can withdraw a request until it is answered. */
export function canWithdraw(request: Pick<RequestView, "direction" | "status">): boolean {
  return request.direction === "sent" && request.status === "pending";
}

/**
 * What the lists show. The database keeps `pending` for a request whose slot has passed (nothing
 * sweeps it), so it is shown as expired here; an accepted request whose meeting was cancelled is
 * shown as cancelled (the request itself stays accepted for the organizer's numbers).
 */
export function effectiveStatus(
  request: { status: MeetingRequestStatus; endsAt: string; meetingStatus: MeetingStatus | null },
  now: Date,
): MeetingRequestStatus {
  if (request.status === "pending" && new Date(request.endsAt).getTime() <= now.getTime()) return "expired";
  if (request.status === "accepted" && request.meetingStatus === "cancelled") return "cancelled";
  return request.status;
}

/** True when a slot is over (its request can no longer be accepted). */
export function slotHasPassed(endsAt: string, now: Date): boolean {
  return new Date(endsAt).getTime() <= now.getTime();
}

// ---------------------------------------------------------------------------------------------
// Status filters (/requests?status=)
// ---------------------------------------------------------------------------------------------

export const REQUEST_STATUSES = ["pending", "accepted", "declined", "cancelled", "expired"] as const satisfies readonly MeetingRequestStatus[];

const statusFilterSchema = z.enum(REQUEST_STATUSES);

/** The status filter from the query string; anything invalid means "all" (a stale link never breaks the page). */
export function parseStatusFilter(value: string | string[] | undefined): MeetingRequestStatus | null {
  const parsed = statusFilterSchema.safeParse(typeof value === "string" ? value.trim() : undefined);
  return parsed.success ? parsed.data : null;
}

export function filterByStatus<T extends Pick<RequestView, "status">>(requests: readonly T[], status: MeetingRequestStatus | null): T[] {
  return status ? requests.filter((r) => r.status === status) : [...requests];
}

/** How many requests each status has (for the filter chips). */
export function statusCounts(requests: readonly Pick<RequestView, "status">[]): Record<MeetingRequestStatus, number> {
  const counts: Record<MeetingRequestStatus, number> = { pending: 0, accepted: 0, declined: 0, cancelled: 0, expired: 0 };
  for (const request of requests) counts[request.status] += 1;
  return counts;
}

/** /requests link with a status filter (none = all). */
export function requestsHref(status: MeetingRequestStatus | null): string {
  return status ? `/requests?status=${status}` : "/requests";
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

/** "Thu 10 Dec, 9:00–9:15 AM" in the event time zone. */
export function requestTimeLabel(request: Pick<RequestView, "startsAt" | "endsAt">, timeZone: string = DEFAULT_TIME_ZONE): string {
  const day = formatDayLabel(localDay(new Date(request.startsAt), timeZone));
  return `${day}, ${formatTimeRange(request.startsAt, request.endsAt, timeZone)}`;
}
