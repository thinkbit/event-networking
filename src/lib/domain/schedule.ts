/**
 * Meeting windows and locations (NET-05): input validation and pure scheduling rules for the
 * organizer "Slots & locations" screen. No I/O.
 *
 * The database enforces the same rules (migration *_slots_locations_core.sql):
 *   slot length 10-60 minutes that divides the window evenly (23514), windows of one event never
 *   overlap (NW008), a window with meetings or requests cannot be edited or deleted (NW004).
 * Validate here first for clear messages; the database stays the real guard.
 */
import { z } from "zod";

import { errorMessage } from "./errors";
import { isIsoDate } from "./events";
import {
  DEFAULT_TIME_ZONE,
  generateSlots,
  MAX_BREAKS_PER_WINDOW,
  overlaps,
  zonedTimeToUtc,
  type TimeRange,
} from "./slots";

export const WINDOW_MIN_SLOT_MINUTES = 10;
export const WINDOW_MAX_SLOT_MINUTES = 60;
export const LOCATION_NAME_MAX = 100;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Minutes since midnight for "HH:mm". */
export function minutesOfDay(time: string): number {
  if (!TIME.test(time)) throw new RangeError("time must be HH:mm (00:00-23:59)");
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/** "HH:mm" for minutes since midnight (0-1439). */
export function timeOfDay(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export type WindowTimesIssue = "end_before_start" | "slot_out_of_range" | "slot_does_not_fit";

/**
 * Checks a window's local times and slot length. Returns null when valid.
 *   end_before_start   end is not after start
 *   slot_out_of_range  slot length is not a whole number from 10 to 60
 *   slot_does_not_fit  the window is not a whole number of slots (shorter than one slot, or a tail)
 */
export function checkWindowTimes(startTime: string, endTime: string, slotMinutes: number): WindowTimesIssue | null {
  const start = minutesOfDay(startTime);
  const end = minutesOfDay(endTime);
  if (end <= start) return "end_before_start";
  if (!Number.isInteger(slotMinutes) || slotMinutes < WINDOW_MIN_SLOT_MINUTES || slotMinutes > WINDOW_MAX_SLOT_MINUTES) {
    return "slot_out_of_range";
  }
  if ((end - start) % slotMinutes !== 0) return "slot_does_not_fit";
  return null;
}

export const WINDOW_ISSUE_MESSAGES: Record<WindowTimesIssue, string> = {
  end_before_start: "The window must end after it starts.",
  slot_out_of_range: `Slot length must be ${WINDOW_MIN_SLOT_MINUTES} to ${WINDOW_MAX_SLOT_MINUTES} minutes.`,
  slot_does_not_fit: "The slot length does not fit the window evenly. Change the end time or the slot length.",
};

/** Slot lengths that divide a window of `start`-`end` evenly (for hints in the form). */
export function fittingSlotLengths(startTime: string, endTime: string): number[] {
  const length = minutesOfDay(endTime) - minutesOfDay(startTime);
  if (length <= 0) return [];
  const out: number[] = [];
  for (let m = WINDOW_MIN_SLOT_MINUTES; m <= WINDOW_MAX_SLOT_MINUTES; m++) {
    if (length % m === 0) out.push(m);
  }
  return out;
}

/** Every calendar day of an event, inclusive ("YYYY-MM-DD"). */
export function eventDays(startsOn: string, endsOn: string): string[] {
  if (!DAY.test(startsOn) || !DAY.test(endsOn)) throw new RangeError("dates must be YYYY-MM-DD");
  const days: string[] = [];
  const cursor = new Date(`${startsOn}T00:00:00Z`);
  const last = new Date(`${endsOn}T00:00:00Z`);
  while (cursor.getTime() <= last.getTime() && days.length < 366) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

/** "Thu, Dec 10" for a calendar day (meeting_windows.day is already the local day: no zone shift). */
export function formatDayLabel(day: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${day}T00:00:00Z`),
  );
}

/** A break inside a window, in local "HH:mm" times (NET-05-5). */
export type BreakDraft = { start: string; end: string };

export type WindowDraft = {
  day: string;
  startTime: string;
  endTime: string;
  slotMinutes: number;
  /** NET-05-5: breaks in local "HH:mm" times. */
  breakTimes?: readonly BreakDraft[];
};

/** The instants of a window drafted in local time (event time zone). */
export function windowRange(draft: WindowDraft, timeZone: string = DEFAULT_TIME_ZONE): TimeRange {
  return {
    startsAt: zonedTimeToUtc(draft.day, draft.startTime, timeZone),
    endsAt: zonedTimeToUtc(draft.day, draft.endTime, timeZone),
  };
}

/** Preview of the slots save_meeting_window() will generate (empty when the draft is invalid). */
export function previewWindowSlots(draft: WindowDraft, timeZone: string = DEFAULT_TIME_ZONE): TimeRange[] {
  if (!DAY.test(draft.day) || !TIME.test(draft.startTime) || !TIME.test(draft.endTime)) return [];
  if (checkWindowTimes(draft.startTime, draft.endTime, draft.slotMinutes)) return [];
  const breaks = draft.breakTimes ?? [];
  if (checkBreaks(draft.startTime, draft.endTime, breaks)) return [];
  const range = windowRange(draft, timeZone);
  return generateSlots({
    startAt: range.startsAt,
    endAt: range.endsAt,
    slotMinutes: draft.slotMinutes,
    breaks: breaks.map((b) => ({
      startAt: zonedTimeToUtc(draft.day, b.start, timeZone),
      endAt: zonedTimeToUtc(draft.day, b.end, timeZone),
    })),
  });
}

// -------------------------------------------------------------------------------------------
// Breaks inside a window (NET-05-5)
// -------------------------------------------------------------------------------------------

export type BreakIssue = "break_incomplete" | "break_end_before_start" | "break_outside_window" | "break_overlap" | "too_many_breaks";

export type BreakCheck = { issue: BreakIssue; index: number };

/**
 * Checks a window's breaks (local "HH:mm"). Returns the first problem and the index of the break
 * it is about, or null. Same rules as save_meeting_window() and the meeting_windows triggers:
 * each break ends after it starts and lies inside the window, breaks never overlap (touching is
 * fine), at most MAX_BREAKS_PER_WINDOW.
 */
export function checkBreaks(startTime: string, endTime: string, breaks: readonly BreakDraft[]): BreakCheck | null {
  if (breaks.length > MAX_BREAKS_PER_WINDOW) return { issue: "too_many_breaks", index: MAX_BREAKS_PER_WINDOW };
  if (!TIME.test(startTime) || !TIME.test(endTime)) return null;
  const windowStart = minutesOfDay(startTime);
  const windowEnd = minutesOfDay(endTime);
  const ranges: { start: number; end: number; index: number }[] = [];
  for (const [index, b] of breaks.entries()) {
    if (!TIME.test(b.start) || !TIME.test(b.end)) return { issue: "break_incomplete", index };
    const start = minutesOfDay(b.start);
    const end = minutesOfDay(b.end);
    if (end <= start) return { issue: "break_end_before_start", index };
    if (start < windowStart || end > windowEnd) return { issue: "break_outside_window", index };
    ranges.push({ start, end, index });
  }
  for (const a of ranges) {
    const clash = ranges.find((b) => b.index > a.index && a.start < b.end && b.start < a.end);
    if (clash) return { issue: "break_overlap", index: clash.index };
  }
  return null;
}

export const BREAK_ISSUE_MESSAGES: Record<BreakIssue, string> = {
  break_incomplete: "Enter a start and an end time for the break.",
  break_end_before_start: "A break must end after it starts.",
  break_outside_window: "A break must be inside the window's start and end times.",
  break_overlap: "Breaks must not overlap each other.",
  too_many_breaks: `A window can have at most ${MAX_BREAKS_PER_WINDOW} breaks.`,
};

/**
 * Number of slots a window of local times gets: same algorithm as generateSlots() / generate_slots()
 * in wall-clock minutes (a slot that would overlap a break restarts at its end; a short tail is
 * dropped). For messages only: the database counts the real slots.
 */
export function countWindowSlots(
  startTime: string,
  endTime: string,
  slotMinutes: number,
  breaks: readonly BreakDraft[] = [],
): number {
  const end = minutesOfDay(endTime);
  const ranges = breaks.map((b) => ({ start: minutesOfDay(b.start), end: minutesOfDay(b.end) }));
  let cursor = minutesOfDay(startTime);
  let count = 0;
  if (!Number.isInteger(slotMinutes) || slotMinutes <= 0) return 0;
  while (cursor + slotMinutes <= end) {
    const slotEnd = cursor + slotMinutes;
    const blocking = ranges.filter((b) => b.start < slotEnd && cursor < b.end);
    if (blocking.length > 0) {
      cursor = Math.max(...blocking.map((b) => b.end));
      continue;
    }
    count++;
    cursor = slotEnd;
  }
  return count;
}

/**
 * A first guess for a new break in the form: one slot long, on a slot boundary in the middle of the
 * window, or one slot after the last break; never past the window's end.
 */
export function suggestBreak(window: {
  startTime: string;
  endTime: string;
  slotMinutes: number;
  breaks: readonly BreakDraft[];
}): BreakDraft {
  if (!TIME.test(window.startTime) || !TIME.test(window.endTime)) return { start: "", end: "" };
  const start = minutesOfDay(window.startTime);
  const end = minutesOfDay(window.endTime);
  if (end <= start) return { start: window.startTime, end: window.endTime };
  const slot = Number.isInteger(window.slotMinutes) && window.slotMinutes > 0 ? window.slotMinutes : 15;
  const last = window.breaks.at(-1);
  let from =
    last && TIME.test(last.end) ? minutesOfDay(last.end) + slot : start + Math.floor((end - start) / slot / 2) * slot;
  if (from + slot > end) from = Math.max(start, end - slot);
  return { start: timeOfDay(from), end: timeOfDay(Math.min(from + slot, end)) };
}

/** "10:30–10:45" for a break, or "10:30–10:45, 15:00–15:15" for several. */
export function formatBreaks(breaks: readonly BreakDraft[]): string {
  return breaks.map((b) => `${b.start}–${b.end}`).join(", ");
}

/** The first existing window (other than `ignoreId`) that overlaps `range`, or null. Touching is fine. */
export function findOverlappingWindow<T extends TimeRange & { id: string }>(
  range: TimeRange,
  existing: readonly T[],
  ignoreId?: string | null,
): T | null {
  return existing.find((w) => w.id !== ignoreId && overlaps(range, w)) ?? null;
}

/** True when any slot id of the window appears in `bookedSlotIds` (meetings or requests). */
export function isWindowLocked(windowSlotIds: readonly string[], bookedSlotIds: ReadonlySet<string>): boolean {
  return windowSlotIds.some((id) => bookedSlotIds.has(id));
}

// -------------------------------------------------------------------------------------------
// zod schemas for the server actions
// -------------------------------------------------------------------------------------------

export const meetingWindowInput = z
  .object({
    eventId: z.uuid("Pick an event."),
    windowId: z.uuid().nullish(),
    // A real calendar day: "2026-02-30" matches the pattern but the database cannot read it (22008).
    day: z.string().refine(isIsoDate, "Pick a day."),
    startTime: z.string().regex(TIME, "Enter a start time (HH:mm)."),
    endTime: z.string().regex(TIME, "Enter an end time (HH:mm)."),
    slotMinutes: z.coerce
      .number({ error: "Enter the slot length in minutes." })
      .int("Slot length must be a whole number of minutes."),
    // NET-05-5: breaks inside the window, local times. Missing = no breaks.
    breaks: z
      .array(
        z.object({
          start: z.string().regex(TIME, BREAK_ISSUE_MESSAGES.break_incomplete),
          end: z.string().regex(TIME, BREAK_ISSUE_MESSAGES.break_incomplete),
        }),
      )
      .max(MAX_BREAKS_PER_WINDOW, BREAK_ISSUE_MESSAGES.too_many_breaks)
      .default([]),
  })
  .superRefine((value, ctx) => {
    // Field errors are reported above; only compare times that parsed.
    if (!TIME.test(value.startTime) || !TIME.test(value.endTime) || !Number.isFinite(value.slotMinutes)) return;
    const issue = checkWindowTimes(value.startTime, value.endTime, value.slotMinutes);
    if (issue) {
      ctx.addIssue({
        code: "custom",
        message: WINDOW_ISSUE_MESSAGES[issue],
        path: [issue === "end_before_start" ? "endTime" : "slotMinutes"],
      });
      return;
    }
    const breakIssue = checkBreaks(value.startTime, value.endTime, value.breaks);
    if (breakIssue) {
      ctx.addIssue({ code: "custom", message: BREAK_ISSUE_MESSAGES[breakIssue.issue], path: ["breaks", breakIssue.index] });
      return;
    }
    if (countWindowSlots(value.startTime, value.endTime, value.slotMinutes, value.breaks) === 0) {
      ctx.addIssue({ code: "custom", message: SCHEDULE_ERRORS.breaksLeaveNoSlot, path: ["breaks"] });
    }
  });

export type MeetingWindowInput = z.input<typeof meetingWindowInput>;

export const windowIdInput = z.object({ id: z.uuid() });

const locationName = z
  .string()
  .trim()
  .min(1, "Enter a name, e.g. Table 1 or Room A.")
  .max(LOCATION_NAME_MAX, `Use at most ${LOCATION_NAME_MAX} characters.`);

export const createLocationInput = z.object({
  eventId: z.uuid("Pick an event."),
  name: locationName,
  // NET-05-5: optional attendee group the new location is reserved for.
  reservedGroupId: z.uuid().nullish(),
});
export const renameLocationInput = z.object({ id: z.uuid(), name: locationName });
export const locationActiveInput = z.object({ id: z.uuid(), active: z.boolean() });
export const locationIdInput = z.object({ id: z.uuid() });
/** NET-05-5: reserve a location for an attendee group (null = open to every meeting). */
export const locationReservationInput = z.object({ id: z.uuid(), groupId: z.uuid().nullable() });

/** First zod issue message, for a single-line form error. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Check the form and try again.";
}

/** True when `name` matches an existing location name (case-insensitive, trimmed). */
export function isLocationNameTaken(
  name: string,
  existing: readonly { id: string; name: string }[],
  ignoreId?: string | null,
): boolean {
  const key = name.trim().toLowerCase();
  return existing.some((l) => l.id !== ignoreId && l.name.trim().toLowerCase() === key);
}

/** Next sort_order after the existing locations. */
export function nextLocationSortOrder(existing: readonly { sort_order: number }[]): number {
  return existing.reduce((max, l) => Math.max(max, l.sort_order), 0) + 1;
}

// -------------------------------------------------------------------------------------------
// Error messages
// -------------------------------------------------------------------------------------------

export const SCHEDULE_ERRORS = {
  windowLocked:
    "This window already has meetings or meeting requests, so its times can't be changed or deleted. Cancel or move them first.",
  windowOverlap: "This window overlaps another meeting window of the event. Pick times that don't overlap.",
  windowInvalid:
    "Check the window: it must be within the event dates, end after it starts, and fit a whole number of 10–60 minute slots.",
  locationTaken: "A location with this name already exists in this event. Pick another name.",
  locationInUse: "This location already has meetings, so it can't be deleted. Deactivate it instead.",
  breaksLeaveNoSlot: "The breaks leave no meeting slot in this window. Shorten or remove a break.",
  groupNotFound: "That attendee group no longer exists in this event. Refresh the page and pick another.",
} as const;

/** User-facing message for a database error from a meeting window action. */
export function windowErrorMessage(error: { code?: string | null } | null | undefined): string {
  switch (error?.code) {
    case "NW004":
      return SCHEDULE_ERRORS.windowLocked;
    case "NW008":
    case "23P01":
      return SCHEDULE_ERRORS.windowOverlap;
    case "23514":
      return SCHEDULE_ERRORS.windowInvalid;
    default:
      return errorMessage(error);
  }
}

/** User-facing message for a database error from a location action. */
export function locationErrorMessage(error: { code?: string | null } | null | undefined): string {
  switch (error?.code) {
    case "23505":
      return SCHEDULE_ERRORS.locationTaken;
    case "23503":
      return SCHEDULE_ERRORS.locationInUse;
    default:
      return errorMessage(error);
  }
}
