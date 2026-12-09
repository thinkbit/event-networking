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
