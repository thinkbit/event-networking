/**
 * Organizer dashboard figures (NET-08). Pure functions, no I/O.
 *
 * The numbers are computed in the database by networking.event_dashboard(event): one row for
 * "all days" (day = null) followed by one row per event day (see the migration header for how each
 * figure is attributed to a day). This file validates those rows and derives the rates.
 */
import { z } from "zod";

import { formatPercentValue, percentWithOneDecimal } from "./numbers";

/** Raw row of networking.event_dashboard(). `day` is a local date "YYYY-MM-DD", null = all days. */
export type DashboardRow = {
  day: string | null;
  attendees_joined: number;
  profiles_completed: number;
  requests_sent: number;
  requests_accepted: number;
  meetings_booked: number;
  meetings_held: number;
};

export type DashboardFigures = {
  /** null = all days. */
  day: string | null;
  attendeesJoined: number;
  profilesCompleted: number;
  requestsSent: number;
  requestsAccepted: number;
  meetingsBooked: number;
  meetingsHeld: number;
  /** Percent (one decimal, 62.5) of requests sent that were accepted; null when no request was sent. */
  acceptanceRate: number | null;
  /** Percent (one decimal) of joined attendees with a complete profile; null when nobody joined. */
  profileCompletionRate: number | null;
};

export type EventDashboard = {
  /** The all-days figures. */
  total: DashboardFigures;
  /** One entry per event day, oldest first. */
  days: DashboardFigures[];
};

const count = z.number().int().nonnegative();

/** Validates what the RPC returns before the UI trusts it. */
export const dashboardRowSchema = z.object({
  day: z.iso.date().nullable(),
  attendees_joined: count,
  profiles_completed: count,
  requests_sent: count,
  requests_accepted: count,
  meetings_booked: count,
  meetings_held: count,
});

/** Percent `part / whole` (0-100, one decimal: 62.5), or null when `whole` is 0. */
export function percentOf(part: number, whole: number): number | null {
  return percentWithOneDecimal(part, whole);
}

/** Acceptance rate = accepted requests / requests sent (every status counts as sent). */
export function acceptanceRate(accepted: number, sent: number): number | null {
  return percentOf(accepted, sent);
}

/** "40.0%" (always one decimal) or "–" when there is nothing to divide by. */
export function formatPercent(value: number | null): string {
  return formatPercentValue(value);
}

export function toFigures(row: DashboardRow): DashboardFigures {
  return {
    day: row.day,
    attendeesJoined: row.attendees_joined,
    profilesCompleted: row.profiles_completed,
    requestsSent: row.requests_sent,
    requestsAccepted: row.requests_accepted,
    meetingsBooked: row.meetings_booked,
    meetingsHeld: row.meetings_held,
    acceptanceRate: acceptanceRate(row.requests_accepted, row.requests_sent),
    profileCompletionRate: percentOf(row.profiles_completed, row.attendees_joined),
  };
}

/**
 * Validates the RPC result and splits it into the all-days figures and the per-day figures.
 * Throws when the data has the wrong shape or the all-days row is missing.
 */
export function parseEventDashboard(data: unknown): EventDashboard {
  const rows = z.array(dashboardRowSchema).parse(data);
  const total = rows.find((row) => row.day === null);
  if (!total) throw new Error("Dashboard result has no all-days row");
  const days = rows
    .filter((row): row is DashboardRow & { day: string } => row.day !== null)
    .sort((a, b) => a.day.localeCompare(b.day))
    .map(toFigures);
  return { total: toFigures(total), days };
}

/** The selected day when it is one of the event's days; null (= all days) otherwise. */
export function resolveDay(day: string | null | undefined, dayOptions: readonly string[]): string | null {
  return day && dayOptions.includes(day) ? day : null;
}

/** Figures for the selected day, or the all-days figures. */
export function selectFigures(dashboard: EventDashboard, day: string | null): DashboardFigures {
  if (day === null) return dashboard.total;
  return dashboard.days.find((d) => d.day === day) ?? dashboard.total;
}

/** "Thu, Dec 10, 2026" for a local date "YYYY-MM-DD" (a calendar date, so no time zone shift). */
export function formatDayLabel(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  if (!year || !month || !date) return day;
  return new Intl.DateTimeFormat("en-PH", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, date)));
}
