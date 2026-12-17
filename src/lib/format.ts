/** Small display helpers shared by pages. Pure, no I/O. */

const MONTH_DAY = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });
const MONTH_DAY_YEAR = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function parseDay(day: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Event dates (`events.starts_on` / `ends_on`, plain `YYYY-MM-DD` days) as "Dec 10, 2026" or
 * "Dec 10 – 11, 2026". Days are calendar dates, so no time zone conversion is applied.
 */
export function formatEventDates(startsOn: string, endsOn: string): string {
  const start = parseDay(startsOn);
  const end = parseDay(endsOn);
  if (!start) return startsOn;
  if (!end || startsOn === endsOn) return MONTH_DAY_YEAR.format(start);
  if (startsOn.slice(0, 4) === endsOn.slice(0, 4)) {
    return `${MONTH_DAY.format(start)} – ${MONTH_DAY.format(end)}, ${startsOn.slice(0, 4)}`;
  }
  return `${MONTH_DAY_YEAR.format(start)} – ${MONTH_DAY_YEAR.format(end)}`;
}

/** Up to two initials for an avatar fallback: the first letters of the first two words ("Sample Attendee 01" -> "SA"). */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const letters = words.slice(0, 2).map((word) => [...word][0] ?? "");
  return letters.join("").toUpperCase();
}

// ------------------------------------------------------------------------------------------
// Event dates and times (NET-01-4): day first, always in the event's own time zone.
// ------------------------------------------------------------------------------------------

const DAY_PARTS = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const DAY_MONTH = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** "10 Dec 2026" for a calendar day (`YYYY-MM-DD`). Days carry no time zone, so none is applied. */
export function formatEventDay(day: string): string {
  const date = parseDay(day);
  return date ? DAY_PARTS.format(date) : day;
}

/** "10 Dec 2026", "10 – 11 Dec 2026" or "30 Dec 2026 – 2 Jan 2027" for an event's start and end day. */
export function formatEventDayRange(startsOn: string, endsOn: string): string {
  const start = parseDay(startsOn);
  const end = parseDay(endsOn);
  if (!start) return startsOn;
  if (!end || startsOn === endsOn) return formatEventDay(startsOn);
  if (startsOn.slice(0, 4) !== endsOn.slice(0, 4)) return `${formatEventDay(startsOn)} – ${formatEventDay(endsOn)}`;
  if (startsOn.slice(0, 7) === endsOn.slice(0, 7)) {
    return `${start.getUTCDate()} – ${DAY_PARTS.format(end)}`;
  }
  return `${DAY_MONTH.format(start)} – ${DAY_PARTS.format(end)}`;
}

/**
 * "10 Dec 2026, 9:00 AM": an instant (ISO string or Date) shown in the event's time zone, with a
 * 12-hour clock. Built from parts so the result never contains a narrow no-break space, whatever
 * the runtime's ICU version. An invalid instant or time zone returns the input text.
 */
export function formatEventDateTime(instant: string | Date, timeZone: string): string {
  const date = typeof instant === "string" ? new Date(instant) : instant;
  if (Number.isNaN(date.getTime())) return String(instant);
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).formatToParts(date);
    const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
    return `${get("day")} ${get("month")} ${get("year")}, ${get("hour")}:${get("minute")} ${get("dayPeriod").toUpperCase()}`;
  } catch {
    return String(instant);
  }
}
