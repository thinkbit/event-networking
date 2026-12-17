import { z } from "zod";

/**
 * Server-side validation of the /organize query string (?event=<uuid>&day=YYYY-MM-DD).
 * Each field is validated on its own: a bad `day` must not throw away a good `event`.
 * A parsed event id is only a request: the page still checks it against the events the user
 * manages, and the database (networking.can_manage_event) is the real check.
 */
const eventIdSchema = z.uuid();
const daySchema = z.iso.date();

export type DashboardQuery = {
  eventId: string | null;
  day: string | null;
};

function firstString(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function parseDashboardQuery(
  raw: Record<string, string | string[] | undefined>,
): DashboardQuery {
  const event = eventIdSchema.safeParse(firstString(raw.event)?.trim());
  const day = daySchema.safeParse(firstString(raw.day)?.trim());
  return {
    eventId: event.success ? event.data.toLowerCase() : null,
    day: day.success ? day.data : null,
  };
}

/** Builds the dashboard URL for an event and an optional day. */
export function dashboardHref(eventId: string, day: string | null): string {
  const params = new URLSearchParams({ event: eventId });
  if (day) params.set("day", day);
  return `/organize?${params.toString()}`;
}
