/**
 * Meeting slots (NET-05): generation from meeting windows, overlap/conflict detection and
 * time-zone helpers. Pure functions, no I/O.
 *
 * Slots are stored in networking.slots and created by the RPC networking.generate_slots(window_id),
 * which uses the SAME algorithm as generateSlots() below. Use this file to preview slots in forms
 * and to reason about times in the UI; keep both in sync.
 *
 * All instants are JS Dates (UTC internally). Ranges are half-open: [startsAt, endsAt).
 */

export const DEFAULT_TIME_ZONE = "Asia/Manila";
export const MIN_SLOT_MINUTES = 5;
export const MAX_SLOT_MINUTES = 240;
/** At most this many slots per meeting window (constraint meeting_windows_max_slots, generate_slots: 23514). */
export const MAX_SLOTS_PER_WINDOW = 500;
/** At most this many breaks per meeting window (constraint meeting_windows_breaks_max, generate_slots: 23514). */
export const MAX_BREAKS_PER_WINDOW = 20;

export type TimeRange = { startsAt: Date; endsAt: Date };

export type MeetingWindowInput = {
  startAt: Date | string;
  endAt: Date | string;
  slotMinutes: number;
  /** Optional breaks inside the window; no slot overlaps a break. */
  breaks?: ReadonlyArray<{ startAt: Date | string; endAt: Date | string }>;
};

function toDate(value: Date | string, label: string): Date {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) throw new RangeError(`${label} is not a valid date`);
  return date;
}

/** True when two half-open ranges share any instant (touching ends do not overlap). */
export function overlaps(a: TimeRange, b: TimeRange): boolean {
  return a.startsAt.getTime() < b.endsAt.getTime() && b.startsAt.getTime() < a.endsAt.getTime();
}

/**
 * Splits a window into slots of `slotMinutes`:
 * step from startAt; a slot that would overlap a break restarts at that break's end;
 * a trailing partial slot is dropped. Mirrors networking.generate_slots().
 */
export function generateSlots(window: MeetingWindowInput): TimeRange[] {
  const start = toDate(window.startAt, "startAt");
  const end = toDate(window.endAt, "endAt");
  const minutes = window.slotMinutes;

  if (!Number.isInteger(minutes) || minutes < MIN_SLOT_MINUTES || minutes > MAX_SLOT_MINUTES) {
    throw new RangeError(`slotMinutes must be a whole number from ${MIN_SLOT_MINUTES} to ${MAX_SLOT_MINUTES}`);
  }
  if (end.getTime() <= start.getTime()) throw new RangeError("endAt must be after startAt");
  // Same caps as the database, checked before any slot is built (a crafted window cannot make millions).
  if (Math.floor((end.getTime() - start.getTime()) / (minutes * 60_000)) > MAX_SLOTS_PER_WINDOW) {
    throw new RangeError(`a window can hold at most ${MAX_SLOTS_PER_WINDOW} slots`);
  }
  if ((window.breaks?.length ?? 0) > MAX_BREAKS_PER_WINDOW) {
    throw new RangeError(`a window can have at most ${MAX_BREAKS_PER_WINDOW} breaks`);
  }

  const breaks: TimeRange[] = (window.breaks ?? []).map((b, i) => {
    const range = { startsAt: toDate(b.startAt, `breaks[${i}].startAt`), endsAt: toDate(b.endAt, `breaks[${i}].endAt`) };
    if (range.endsAt.getTime() <= range.startsAt.getTime()) {
      throw new RangeError(`breaks[${i}] must end after it starts`);
    }
    return range;
  });

  const lengthMs = minutes * 60_000;
  const slots: TimeRange[] = [];
  let cursor = start.getTime();

  while (cursor + lengthMs <= end.getTime()) {
    const candidate = { startsAt: new Date(cursor), endsAt: new Date(cursor + lengthMs) };
    const blocking = breaks.filter((b) => overlaps(candidate, b));
    if (blocking.length > 0) {
      cursor = Math.max(...blocking.map((b) => b.endsAt.getTime()));
      continue;
    }
    slots.push(candidate);
    cursor += lengthMs;
  }

  return slots;
}

/**
 * Returns every pair of overlapping items (e.g. two meetings of one attendee, or two windows).
 * Sorted sweep: O(n log n + pairs). Pairs are [earlier, later] by start time.
 */
export function findConflicts<T extends TimeRange>(items: readonly T[]): Array<[T, T]> {
  const sorted = [...items].sort(
    (a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.endsAt.getTime() - b.endsAt.getTime(),
  );
  const conflicts: Array<[T, T]> = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      if (sorted[j].startsAt.getTime() >= sorted[i].endsAt.getTime()) break;
      conflicts.push([sorted[i], sorted[j]]);
    }
  }
  return conflicts;
}

/** True when `range` overlaps any of `busy`. */
export function isBusy(range: TimeRange, busy: readonly TimeRange[]): boolean {
  return busy.some((b) => overlaps(range, b));
}

/** Offset of `timeZone` from UTC at `instant`, in minutes (Asia/Manila: +480). */
export function timeZoneOffsetMinutes(instant: Date, timeZone: string = DEFAULT_TIME_ZONE): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

/**
 * Converts a wall-clock time in `timeZone` to an instant.
 * zonedTimeToUtc("2026-12-10", "09:00") -> 2026-12-10T01:00:00Z (Asia/Manila, UTC+8, no DST).
 */
export function zonedTimeToUtc(day: string, time: string, timeZone: string = DEFAULT_TIME_ZONE): Date {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d) throw new RangeError("day must be YYYY-MM-DD");
  if (!t || Number(t[1]) > 23 || Number(t[2]) > 59) throw new RangeError("time must be HH:mm (00:00-23:59)");

  const wallAsUtc = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  const check = new Date(wallAsUtc);
  if (check.getUTCDate() !== Number(d[3]) || check.getUTCMonth() !== Number(d[2]) - 1) {
    throw new RangeError("day is not a calendar date");
  }
  // Two passes handle zones whose offset differs on either side of a DST change.
  let guess = wallAsUtc - timeZoneOffsetMinutes(new Date(wallAsUtc), timeZone) * 60_000;
  guess = wallAsUtc - timeZoneOffsetMinutes(new Date(guess), timeZone) * 60_000;
  return new Date(guess);
}

/** Local calendar day ("YYYY-MM-DD") of an instant in `timeZone` (what meeting_windows.day stores). */
export function localDay(instant: Date, timeZone: string = DEFAULT_TIME_ZONE): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
}

/** "09:00" style 24-hour local time of an instant in `timeZone`. */
export function formatLocalTime(instant: Date, timeZone: string = DEFAULT_TIME_ZONE): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(instant);
}

/** "09:00–09:15" label for a slot in `timeZone`. */
export function formatSlotLabel(slot: TimeRange, timeZone: string = DEFAULT_TIME_ZONE): string {
  return `${formatLocalTime(slot.startsAt, timeZone)}–${formatLocalTime(slot.endsAt, timeZone)}`;
}
