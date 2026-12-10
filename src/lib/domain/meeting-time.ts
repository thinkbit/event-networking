/**
 * Meeting times as attendees read them (NET-06-4): a 12-hour clock in the event's time zone, the
 * way a badge or a printed agenda shows it ("9:15 AM", "9:15–9:30 AM", "9:15 AM · Table 4"). The
 * organizer screens keep the 24-hour `formatSlotLabel()` of NET-05. Pure, no I/O.
 *
 * Built from Intl parts so the text never contains the narrow no-break space that newer ICU
 * versions put before "AM" (it would make labels differ between Node, browsers and tests).
 */
import { DEFAULT_TIME_ZONE } from "./slots";

type Clock = { time: string; period: string };

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit", hour12: true });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

function toDate(instant: Date | string): Date {
  return typeof instant === "string" ? new Date(instant) : instant;
}

function clock(instant: Date | string, timeZone: string): Clock {
  const parts = formatterFor(timeZone).formatToParts(toDate(instant));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return { time: `${get("hour")}:${get("minute")}`, period: get("dayPeriod").toUpperCase() };
}

/** "9:15 AM" in the event time zone. */
export function formatClockTime(instant: Date | string, timeZone: string = DEFAULT_TIME_ZONE): string {
  const { time, period } = clock(instant, timeZone);
  return `${time} ${period}`;
}

/**
 * "9:15–9:30 AM" for a meeting or slot; "11:45 AM–12:15 PM" when it crosses noon (or midnight),
 * so AM / PM is never ambiguous.
 */
export function formatTimeRange(startsAt: Date | string, endsAt: Date | string, timeZone: string = DEFAULT_TIME_ZONE): string {
  const start = clock(startsAt, timeZone);
  const end = clock(endsAt, timeZone);
  return start.period === end.period
    ? `${start.time}–${end.time} ${end.period}`
    : `${start.time} ${start.period}–${end.time} ${end.period}`;
}

/** The agenda's headline: start time and table, readable at a glance ("9:15 AM · Table 4"). */
export function formatAtAGlance(startsAt: Date | string, locationName: string, timeZone: string = DEFAULT_TIME_ZONE): string {
  return `${formatClockTime(startsAt, timeZone)} · ${locationName}`;
}

/** Whole minutes between two instants ("15 min" on the agenda). */
export function durationMinutes(startsAt: Date | string, endsAt: Date | string): number {
  return Math.round((toDate(endsAt).getTime() - toDate(startsAt).getTime()) / 60_000);
}
