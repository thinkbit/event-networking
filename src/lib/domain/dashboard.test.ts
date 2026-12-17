import { describe, expect, it } from "vitest";

import {
  acceptanceRate,
  formatDayLabel,
  formatPercent,
  parseEventDashboard,
  percentOf,
  resolveDay,
  selectFigures,
  toFigures,
  type DashboardRow,
} from "./dashboard";

/** The rows networking.event_dashboard() returns for the seed data (supabase/seed.sql, event 1). */
const SEED_ROWS: DashboardRow[] = [
  { day: null, attendees_joined: 10, profiles_completed: 0, requests_sent: 5, requests_accepted: 2, meetings_booked: 2, meetings_held: 0 },
  { day: "2026-12-10", attendees_joined: 10, profiles_completed: 0, requests_sent: 5, requests_accepted: 2, meetings_booked: 2, meetings_held: 0 },
  { day: "2026-12-11", attendees_joined: 10, profiles_completed: 0, requests_sent: 0, requests_accepted: 0, meetings_booked: 0, meetings_held: 0 },
];

describe("percentOf / acceptanceRate", () => {
  it("rounds to one decimal place", () => {
    expect(acceptanceRate(2, 5)).toBe(40);
    expect(acceptanceRate(5, 8)).toBe(62.5);
    expect(acceptanceRate(1, 3)).toBe(33.3);
    expect(acceptanceRate(2, 3)).toBe(66.7);
    expect(acceptanceRate(5, 5)).toBe(100);
    expect(acceptanceRate(0, 5)).toBe(0);
  });

  it("is null when nothing was sent (not 0%)", () => {
    expect(acceptanceRate(0, 0)).toBeNull();
    expect(percentOf(3, 0)).toBeNull();
  });

  it("never leaves 0-100 and ignores non-finite input", () => {
    expect(percentOf(7, 5)).toBe(100);
    expect(percentOf(-1, 5)).toBe(0);
    expect(percentOf(Number.NaN, 5)).toBeNull();
    expect(percentOf(1, Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("formatPercent", () => {
  it("shows a dash when there is no rate", () => {
    expect(formatPercent(null)).toBe("–");
    expect(formatPercent(40)).toBe("40.0%");
    expect(formatPercent(62.5)).toBe("62.5%");
    expect(formatPercent(0)).toBe("0.0%");
  });
});

describe("toFigures", () => {
  it("maps the row and derives the rates", () => {
    expect(toFigures(SEED_ROWS[0])).toEqual({
      day: null,
      attendeesJoined: 10,
      profilesCompleted: 0,
      requestsSent: 5,
      requestsAccepted: 2,
      meetingsBooked: 2,
      meetingsHeld: 0,
      acceptanceRate: 40,
      profileCompletionRate: 0,
    });
  });

  it("has no rates for an empty day", () => {
    const empty = toFigures({ ...SEED_ROWS[2], attendees_joined: 0 });
    expect(empty.acceptanceRate).toBeNull();
    expect(empty.profileCompletionRate).toBeNull();
  });
});

describe("parseEventDashboard (seed data figures)", () => {
  const dashboard = parseEventDashboard(SEED_ROWS);

  it("matches the seed counts: 10 joined, 5 requests, 2 accepted (40%), 2 meetings booked, 0 held", () => {
    expect(dashboard.total).toMatchObject({
      attendeesJoined: 10,
      profilesCompleted: 0,
      requestsSent: 5,
      requestsAccepted: 2,
      acceptanceRate: 40,
      meetingsBooked: 2,
      meetingsHeld: 0,
    });
  });

  it("splits the days, oldest first, regardless of row order", () => {
    const shuffled = parseEventDashboard([SEED_ROWS[2], SEED_ROWS[0], SEED_ROWS[1]]);
    expect(shuffled.days.map((d) => d.day)).toEqual(["2026-12-10", "2026-12-11"]);
    expect(shuffled.total.day).toBeNull();
  });

  it("day figures add up to the all-days figures for requests and meetings", () => {
    const sum = (pick: (d: (typeof dashboard.days)[number]) => number) =>
      dashboard.days.reduce((acc, d) => acc + pick(d), 0);
    expect(sum((d) => d.requestsSent)).toBe(dashboard.total.requestsSent);
    expect(sum((d) => d.requestsAccepted)).toBe(dashboard.total.requestsAccepted);
    expect(sum((d) => d.meetingsBooked)).toBe(dashboard.total.meetingsBooked);
    expect(sum((d) => d.meetingsHeld)).toBe(dashboard.total.meetingsHeld);
  });

  it("rejects a result without the all-days row", () => {
    expect(() => parseEventDashboard(SEED_ROWS.slice(1))).toThrow(/all-days/);
  });

  it("rejects malformed rows", () => {
    expect(() => parseEventDashboard(null)).toThrow();
    expect(() => parseEventDashboard([{ ...SEED_ROWS[0], requests_sent: -1 }])).toThrow();
    expect(() => parseEventDashboard([{ ...SEED_ROWS[0], requests_sent: 1.5 }])).toThrow();
    expect(() => parseEventDashboard([{ ...SEED_ROWS[0], day: "10 Dec 2026" }])).toThrow();
    expect(() => parseEventDashboard([{ ...SEED_ROWS[0], meetings_held: "2" }])).toThrow();
  });
});

describe("resolveDay / selectFigures", () => {
  const dashboard = parseEventDashboard([
    SEED_ROWS[0],
    { ...SEED_ROWS[1], requests_sent: 4, requests_accepted: 1 },
    SEED_ROWS[2],
  ]);
  const options = ["2026-12-10", "2026-12-11"];

  it("accepts only days that belong to the event", () => {
    expect(resolveDay("2026-12-10", options)).toBe("2026-12-10");
    expect(resolveDay("2026-12-12", options)).toBeNull();
    expect(resolveDay("", options)).toBeNull();
    expect(resolveDay(null, options)).toBeNull();
    expect(resolveDay(undefined, options)).toBeNull();
  });

  it("shows all days, or the figures of one day", () => {
    expect(selectFigures(dashboard, null)).toBe(dashboard.total);
    expect(selectFigures(dashboard, "2026-12-10")).toMatchObject({ requestsSent: 4, acceptanceRate: 25 });
    expect(selectFigures(dashboard, "2026-12-11")).toMatchObject({ requestsSent: 0, acceptanceRate: null });
    expect(selectFigures(dashboard, "2030-01-01")).toBe(dashboard.total);
  });
});

describe("formatDayLabel", () => {
  it("formats a calendar date without shifting it across time zones", () => {
    expect(formatDayLabel("2026-12-10")).toBe("Thu, Dec 10, 2026");
    expect(formatDayLabel("2026-12-11")).toBe("Fri, Dec 11, 2026");
  });

  it("returns the input when it is not a date", () => {
    expect(formatDayLabel("soon")).toBe("soon");
  });
});
