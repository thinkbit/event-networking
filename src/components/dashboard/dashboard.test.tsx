import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { parseEventDashboard } from "@/lib/domain/dashboard";
import { DayTable } from "./day-table";
import { DayFilter } from "./dashboard-filters";
import { KpiGrid } from "./kpi-grid";

// Rows of networking.event_dashboard() for the seed data (supabase/seed.sql, event 1).
const dashboard = parseEventDashboard([
  { day: null, attendees_joined: 10, profiles_completed: 0, requests_sent: 5, requests_accepted: 2, meetings_booked: 2, meetings_held: 0 },
  { day: "2026-12-10", attendees_joined: 10, profiles_completed: 0, requests_sent: 5, requests_accepted: 2, meetings_booked: 2, meetings_held: 0 },
  { day: "2026-12-11", attendees_joined: 10, profiles_completed: 0, requests_sent: 0, requests_accepted: 0, meetings_booked: 0, meetings_held: 0 },
]);

const EVENT = "e0000000-0000-4000-8000-000000000001";

describe("KpiGrid", () => {
  it("shows the six figures for all days", () => {
    const html = renderToStaticMarkup(<KpiGrid figures={dashboard.total} />);
    for (const label of [
      "Attendees joined",
      "Profiles completed",
      "Requests sent",
      "Acceptance rate",
      "Meetings booked",
      "Meetings held",
    ]) {
      expect(html).toContain(label);
    }
    expect(html).toContain("40%");
    expect(html).toContain("2 of 5 requests accepted");
  });

  it("shows a dash instead of 0% for a day without requests", () => {
    const html = renderToStaticMarkup(<KpiGrid figures={dashboard.days[1]} />);
    expect(html).toContain(">–</dd>");
    expect(html).toContain("No requests yet");
    expect(html).not.toContain(">0%</dd>");
  });
});

describe("DayTable", () => {
  it("lists each event day and the all-days row, and marks the selected day", () => {
    const html = renderToStaticMarkup(
      <DayTable total={dashboard.total} days={dashboard.days} selectedDay="2026-12-11" />,
    );
    expect(html).toContain("Thu, Dec 10, 2026");
    expect(html).toContain("Fri, Dec 11, 2026");
    expect(html).toContain("All days");
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
  });
});

describe("DayFilter", () => {
  it("links to all days and to each event day, keeping the event", () => {
    const html = renderToStaticMarkup(
      <DayFilter eventId={EVENT} days={["2026-12-10", "2026-12-11"]} selectedDay="2026-12-10" />,
    );
    expect(html).toContain(`href="/organize?event=${EVENT}"`);
    expect(html).toContain(`href="/organize?event=${EVENT}&amp;day=2026-12-10"`);
    expect(html).toContain(`href="/organize?event=${EVENT}&amp;day=2026-12-11"`);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });
});
