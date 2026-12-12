import { z } from "zod";

import { EVENT_LIMITS, eventDatesError, isIsoDate } from "@/lib/domain/events";

/**
 * NET-01-5: duplicating an event. The database (networking.duplicate_event) does the copy; these
 * helpers name the copy, validate the form on the server and preview how the dates move.
 */

export const COPY_SUFFIX = " (copy)";

/** "<name> (copy)", shortened so it fits the event name limit. */
export function copyName(name: string): string {
  const base = [...name.trim()].slice(0, EVENT_LIMITS.name - COPY_SUFFIX.length).join("").trimEnd();
  return `${base}${COPY_SUFFIX}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const toUtc = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

/** Whole days from `from` to `to` (YYYY-MM-DD; negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
}

/** `iso` moved by `days` (YYYY-MM-DD). */
export function addDays(iso: string, days: number): string {
  return new Date(toUtc(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The end date that keeps the source event's length when the copy starts on `newStart`. */
export function sameLengthEnd(source: { startsOn: string; endsOn: string }, newStart: string): string | null {
  if (!isIsoDate(newStart)) return null;
  return addDays(newStart, daysBetween(source.startsOn, source.endsOn));
}

/**
 * How the source's meeting-window days move to the new dates: every day shifts by the same number
 * of days as the start date (local times stay the same); days that land outside the new dates are
 * left out. Mirrors networking.duplicate_event so the form can warn before saving.
 */
export function planWindowDays(
  source: { startsOn: string },
  windowDays: readonly string[],
  newStart: string,
  newEnd: string,
): { kept: string[]; skipped: string[] } {
  if (!isIsoDate(newStart) || !isIsoDate(newEnd) || newEnd < newStart) return { kept: [], skipped: [...windowDays] };
  const shift = daysBetween(source.startsOn, newStart);
  const kept: string[] = [];
  const skipped: string[] = [];
  for (const day of windowDays) {
    const moved = addDays(day, shift);
    (moved >= newStart && moved <= newEnd ? kept : skipped).push(moved);
  }
  return { kept, skipped };
}

/**
 * The `skipped` count the duplicate action puts in the copy's URL. Only a small whole number is
 * shown; anything else in a crafted link ("Infinity", "1e9", repeated params) shows nothing.
 */
export function parseSkippedParam(value: string | string[] | undefined): number {
  if (typeof value !== "string" || !/^\d{1,3}$/.test(value)) return 0;
  return Number(value);
}

// ------------------------------------------------------------------------------------------
// Form input (validated again on the server)
// ------------------------------------------------------------------------------------------

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const date = (label: string) =>
  z
    .string()
    .trim()
    .refine((value) => value !== "", `${label} is required.`)
    .refine((value) => value === "" || isIsoDate(value), `${label} must be a valid date.`);

export const duplicateEventSchema = z
  .object({
    name: z
      .string()
      .trim()
      .refine((value) => value.length > 0, "Event name is required.")
      .refine((value) => !CONTROL_CHARS.test(value) && !/[\n\r]/.test(value), "Event name contains characters that are not allowed.")
      .refine((value) => [...value].length <= EVENT_LIMITS.name, `Event name must be at most ${EVENT_LIMITS.name} characters.`),
    startsOn: date("Start date"),
    endsOn: date("End date"),
  })
  .superRefine((value, ctx) => {
    const error = eventDatesError(value.startsOn, value.endsOn);
    if (error) ctx.addIssue({ code: "custom", path: ["endsOn"], message: error });
  });

export type DuplicateEventInput = z.output<typeof duplicateEventSchema>;
export type DuplicateField = "name" | "startsOn" | "endsOn";
export type DuplicateFieldErrors = Partial<Record<DuplicateField, string>>;

const FIELDS: readonly DuplicateField[] = ["name", "startsOn", "endsOn"];

/** Validates the duplicate form. Returns the first message per field. */
export function parseDuplicateInput(
  raw: Partial<Record<DuplicateField, string | null>>,
): { ok: true; data: DuplicateEventInput } | { ok: false; errors: DuplicateFieldErrors } {
  const parsed = duplicateEventSchema.safeParse({
    name: raw.name ?? "",
    startsOn: raw.startsOn ?? "",
    endsOn: raw.endsOn ?? "",
  });
  if (parsed.success) return { ok: true, data: parsed.data };
  const errors: DuplicateFieldErrors = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && (FIELDS as readonly string[]).includes(field) && !(field in errors)) {
      errors[field as DuplicateField] = issue.message;
    }
  }
  return { ok: false, errors };
}

// ------------------------------------------------------------------------------------------
// What is copied and what is left out (shown on the screen and in docs)
// ------------------------------------------------------------------------------------------

export type DuplicateCounts = {
  tagCategories: number;
  tags: number;
  groups: number;
  groupRules: number;
  locations: number;
  windows: number;
};

/** Plain-language lines for the "What is copied" list. Zero counts still show, so nothing looks hidden. */
export function copiedItems(counts: DuplicateCounts): string[] {
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  return [
    "Name, description, venue, time zone and join mode",
    `${n(counts.tagCategories, "tag category", "tag categories")} and ${n(counts.tags, "tag", "tags")}`,
    `${n(counts.groups, "attendee group", "attendee groups")} and ${n(counts.groupRules, "group rule", "group rules")}`,
    n(counts.locations, "location", "locations"),
    `${n(counts.windows, "meeting window", "meeting windows")} (moved to the new dates; slots are made again)`,
  ];
}

export const LEFT_OUT_ITEMS = [
  "Attendees and the invite list",
  "Meeting requests, meetings and availability",
  "Messages, contacts, notes and reports",
  "Archived tags",
  "The join code: the copy gets a new one",
] as const;
