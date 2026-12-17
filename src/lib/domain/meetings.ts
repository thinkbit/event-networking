/**
 * Organizer meetings table (NET-08-2): filters, pagination, outcome rules and row parsing.
 * Pure functions, no I/O. The filtering itself runs in the database (networking.event_meetings);
 * the outcome rules mirror networking.mark_meeting_outcome().
 */
import { z } from "zod";

import type { MeetingStatus } from "@/lib/supabase/types";
import { formatSlotLabel } from "./slots";

export const MEETING_STATUSES = ["scheduled", "held", "no_show", "cancelled"] as const satisfies readonly MeetingStatus[];

export const MEETING_STATUS_LABELS: Record<MeetingStatus, string> = {
  scheduled: "Scheduled",
  held: "Held",
  no_show: "No-show",
  cancelled: "Cancelled",
};

/** What an organizer can mark a meeting as. */
export const MEETING_OUTCOMES = ["held", "no_show"] as const;
export type MeetingOutcome = (typeof MEETING_OUTCOMES)[number];

export const MEETINGS_PAGE_SIZE = 25;
const MAX_PAGE = 10_000;

export function isMeetingOutcome(value: unknown): value is MeetingOutcome {
  return typeof value === "string" && (MEETING_OUTCOMES as readonly string[]).includes(value);
}

/**
 * scheduled -> held | no_show, and corrections held <-> no_show. A cancelled meeting cannot be
 * marked, and marking the current outcome again changes nothing.
 */
export function canMarkOutcome(current: MeetingStatus, target: MeetingOutcome): boolean {
  if (current === "cancelled") return false;
  return current !== target;
}

/** The outcomes that can still be applied to a meeting (empty for cancelled meetings). */
export function outcomeOptions(current: MeetingStatus): MeetingOutcome[] {
  return MEETING_OUTCOMES.filter((outcome) => canMarkOutcome(current, outcome));
}

// ---------------------------------------------------------------------------------------------
// Query string (?event=&day=&status=&location=&group=&page=)
// ---------------------------------------------------------------------------------------------

export type MeetingFilters = {
  day: string | null;
  status: MeetingStatus | null;
  location: string | null;
  group: string | null;
  page: number;
};

export type MeetingsQuery = { eventId: string | null; filters: MeetingFilters };

export const NO_MEETING_FILTERS: MeetingFilters = { day: null, status: null, location: null, group: null, page: 1 };

type RawParams = Record<string, string | string[] | undefined>;

const uuidSchema = z.uuid();
const daySchema = z.iso.date();
const statusSchema = z.enum(MEETING_STATUSES);
const pageSchema = z.coerce.number().int().min(1).max(MAX_PAGE);

function single(raw: RawParams, key: string): string | undefined {
  const value = raw[key];
  return typeof value === "string" ? value.trim() : undefined;
}

/**
 * Validates the query string on the server. Every field is validated on its own and an invalid
 * value is ignored (shown as "all"), so a stale link never breaks the page. The event id is only a
 * request: the page checks it against the events the user manages.
 */
export function parseMeetingsQuery(raw: RawParams): MeetingsQuery {
  const event = uuidSchema.safeParse(single(raw, "event"));
  const day = daySchema.safeParse(single(raw, "day"));
  const status = statusSchema.safeParse(single(raw, "status"));
  const location = uuidSchema.safeParse(single(raw, "location"));
  const group = uuidSchema.safeParse(single(raw, "group"));
  const page = pageSchema.safeParse(single(raw, "page"));
  return {
    eventId: event.success ? event.data.toLowerCase() : null,
    filters: {
      day: day.success ? day.data : null,
      status: status.success ? status.data : null,
      location: location.success ? location.data.toLowerCase() : null,
      group: group.success ? group.data.toLowerCase() : null,
      page: page.success ? page.data : 1,
    },
  };
}

export function hasActiveFilters(filters: MeetingFilters): boolean {
  return filters.day !== null || filters.status !== null || filters.location !== null || filters.group !== null;
}

/** /organize/meetings link for an event with the given filters (only set values appear). */
export function meetingsHref(eventId: string, filters: Partial<MeetingFilters> = {}): string {
  const params = new URLSearchParams({ event: eventId });
  if (filters.day) params.set("day", filters.day);
  if (filters.status) params.set("status", filters.status);
  if (filters.location) params.set("location", filters.location);
  if (filters.group) params.set("group", filters.group);
  if (filters.page && filters.page > 1) params.set("page", String(filters.page));
  return `/organize/meetings?${params.toString()}`;
}

export function pageCount(total: number, pageSize: number = MEETINGS_PAGE_SIZE): number {
  return total <= 0 ? 1 : Math.ceil(total / pageSize);
}

/** Every calendar day from `startsOn` to `endsOn` (YYYY-MM-DD, inclusive), at most `max` days. */
export function eventDays(startsOn: string, endsOn: string, max = 62): string[] {
  const start = daySchema.safeParse(startsOn);
  const end = daySchema.safeParse(endsOn);
  if (!start.success || !end.success) return [];
  const days: string[] = [];
  const cursor = new Date(`${startsOn}T00:00:00Z`);
  const last = new Date(`${endsOn}T00:00:00Z`);
  while (cursor.getTime() <= last.getTime() && days.length < max) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

// ---------------------------------------------------------------------------------------------
// Rows of networking.event_meetings()
// ---------------------------------------------------------------------------------------------

const rowSchema = z.object({
  meeting_id: z.uuid(),
  day: z.iso.date(),
  starts_at: z.string(),
  ends_at: z.string(),
  location_id: z.uuid(),
  location_name: z.string(),
  status: statusSchema,
  attendee_a_id: z.uuid(),
  attendee_a_name: z.string(),
  attendee_a_company: z.string().nullable(),
  attendee_a_group: z.string().nullable(),
  attendee_b_id: z.uuid(),
  attendee_b_name: z.string(),
  attendee_b_company: z.string().nullable(),
  attendee_b_group: z.string().nullable(),
  booked_at: z.string(),
  total_count: z.coerce.number().int().nonnegative(),
});

export type MeetingParty = { id: string; name: string; company: string | null; group: string | null };

export type MeetingRow = {
  id: string;
  day: string;
  startsAt: string;
  endsAt: string;
  locationId: string;
  locationName: string;
  status: MeetingStatus;
  a: MeetingParty;
  b: MeetingParty;
  bookedAt: string;
  /** NET-06-5: an organizer booked it (loaded apart from event_meetings()). */
  bookedByOrganizer?: boolean;
};

/** Validates the RPC result. `total` is the number of meetings matching the filters (all pages). */
export function parseMeetingRows(data: unknown): { rows: MeetingRow[]; total: number } {
  const parsed = z.array(rowSchema).parse(data);
  return {
    total: parsed[0]?.total_count ?? 0,
    rows: parsed.map((r) => ({
      id: r.meeting_id,
      day: r.day,
      startsAt: r.starts_at,
      endsAt: r.ends_at,
      locationId: r.location_id,
      locationName: r.location_name,
      status: r.status,
      a: { id: r.attendee_a_id, name: r.attendee_a_name, company: r.attendee_a_company, group: r.attendee_a_group },
      b: { id: r.attendee_b_id, name: r.attendee_b_name, company: r.attendee_b_company, group: r.attendee_b_group },
      bookedAt: r.booked_at,
    })),
  };
}

/** "09:00–09:15" in the event time zone. */
export function meetingTimeLabel(row: Pick<MeetingRow, "startsAt" | "endsAt">, timeZone: string): string {
  return formatSlotLabel({ startsAt: new Date(row.startsAt), endsAt: new Date(row.endsAt) }, timeZone);
}
