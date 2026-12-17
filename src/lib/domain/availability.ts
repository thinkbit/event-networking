/**
 * Attendee availability (NET-05-2): which of the event's slots the attendee has blocked out, and a
 * day view of their slots as open, blocked or busy (a meeting). Pure functions, no I/O.
 *
 * The database is the real guard: an attendee may only block their own slots (RLS), never a slot in
 * which they have a scheduled meeting (NW020), and nobody can request a blocked slot (NW001). Other
 * attendees only learn "busy" through `attendee_busy_slots()`, never the reason.
 */
import { z } from "zod";

import { errorMessage } from "./errors";
import { formatDayLabel, type SlotOption } from "./meeting-requests";
import { formatTimeRange } from "./meeting-time";
import { DEFAULT_TIME_ZONE, localDay } from "./slots";

/** open = free to be requested; blocked = the attendee cannot meet then; busy = they have a meeting. */
export type SlotAvailability = "open" | "blocked" | "busy";

export type AvailabilitySlot = SlotOption & {
  state: SlotAvailability;
  /** The slot has started (or is over): it can no longer be blocked or unblocked. */
  past: boolean;
  /** "9:00–9:15 AM" in the event time zone. */
  label: string;
};

export type AvailabilityDay = {
  /** Local day in the event time zone, "2026-12-10". */
  day: string;
  /** "Thu 10 Dec" */
  label: string;
  slots: AvailabilitySlot[];
  counts: Record<SlotAvailability, number>;
};

/**
 * State of one slot for its own attendee. `busyIds` comes from `attendee_busy_slots(me)`, which mixes
 * meetings and blocks; a busy slot the attendee did not block is a meeting.
 */
export function slotAvailability(slotId: string, blockedIds: ReadonlySet<string>, busyIds: ReadonlySet<string>): SlotAvailability {
  if (blockedIds.has(slotId)) return "blocked";
  if (busyIds.has(slotId)) return "busy";
  return "open";
}

/** Whether the attendee can still change this slot from the availability page. */
export function canToggleSlot(slot: Pick<AvailabilitySlot, "state" | "past">): boolean {
  return !slot.past && slot.state !== "busy";
}

/** The event's slots grouped by local day (soonest first), each with its state and label. */
export function buildAvailabilityDays(
  slots: readonly SlotOption[],
  options: { blockedIds: Iterable<string>; busyIds: Iterable<string>; now?: Date; timeZone?: string },
): AvailabilityDay[] {
  const blocked = new Set(options.blockedIds);
  const busy = new Set(options.busyIds);
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
  const now = options.now?.getTime() ?? Number.NEGATIVE_INFINITY;
  const days = new Map<string, AvailabilityDay>();

  const sorted = [...slots].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id));
  for (const slot of sorted) {
    const day = localDay(new Date(slot.startsAt), timeZone);
    const group = days.get(day) ?? { day, label: formatDayLabel(day), slots: [], counts: { open: 0, blocked: 0, busy: 0 } };
    const state = slotAvailability(slot.id, blocked, busy);
    group.slots.push({
      ...slot,
      state,
      past: new Date(slot.startsAt).getTime() <= now,
      label: formatTimeRange(slot.startsAt, slot.endsAt, timeZone),
    });
    group.counts[state] += 1;
    days.set(day, group);
  }
  return [...days.values()];
}

/**
 * The day to show: the requested one when the event has it, else today (in the event time zone) when
 * it has slots, else the first day that is not over, else the first day.
 */
export function pickAvailabilityDay(days: readonly AvailabilityDay[], requested: unknown, now: Date = new Date(), timeZone: string = DEFAULT_TIME_ZONE): string | null {
  if (days.length === 0) return null;
  if (typeof requested === "string" && days.some((d) => d.day === requested)) return requested;
  const today = localDay(now, timeZone);
  if (days.some((d) => d.day === today)) return today;
  return days.find((d) => d.day > today)?.day ?? days[0].day;
}

/** Plain-words description of a state for screen readers and the legend. */
export const AVAILABILITY_LABELS: Record<SlotAvailability, string> = {
  open: "Open",
  blocked: "Blocked",
  busy: "Meeting",
};

/**
 * Visible text and accessible name of the Block / Make available button of one slot (NET-05-4).
 * The name starts with the visible text (WCAG 2.5.3 "label in name", axe
 * label-content-name-mismatch), so a voice-control user can say what they see; the time it adds
 * tells the many buttons of a day apart. `slotLabel` is "Thu 17 Dec, 9:15–9:30 AM".
 */
export function slotToggleText(slotLabel: string, blocked: boolean, pending = false): { text: string; name: string } {
  if (blocked) {
    return pending
      ? { text: "Opening…", name: `Opening… ${slotLabel}` }
      : { text: "Make available", name: `Make available: ${slotLabel}` };
  }
  return pending
    ? { text: "Blocking…", name: `Blocking… ${slotLabel}` }
    : { text: "Block", name: `Block ${slotLabel}: I cannot meet then` };
}

const INVALID = "That time slot is not valid. Refresh the page and try again.";

/** Server-side input of the block / unblock action. Only the slot is posted; the attendee comes from the session. */
export const availabilityInput = z.object({
  slotId: z.uuid(INVALID),
  blocked: z.enum(["true", "false"], INVALID).transform((value) => value === "true"),
});

export type AvailabilityInput = z.infer<typeof availabilityInput>;

/** User-facing message for a failed block / unblock. */
export function availabilityErrorMessage(error: { code?: string | null } | null | undefined): string {
  switch (error?.code) {
    case "23503":
      return INVALID;
    default:
      return errorMessage(error);
  }
}
