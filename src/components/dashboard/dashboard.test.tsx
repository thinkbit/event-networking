import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { parseEventDashboard } from "@/lib/domain/dashboard";
import { DayTable } from "./day-table";
import { DayFilter } from "./dashboard-filters";
import { DayChart } from "./day-chart";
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
    expect(html).toContain(">40.0%</dd>");
    expect(html).toContain("2 of 5 requests accepted");
  });

  it("shows a dash instead of 0% for a day without requests", () => {
    const html = renderToStaticMarkup(<KpiGrid figures={dashboard.days[1]} />);
    expect(html).toContain(">–</dd>");
    expect(html).toContain("No requests yet");
    expect(html).not.toContain(">0%</dd>");
  });
});

describe("KpiGrid number format", () => {
  const big = parseEventDashboard([
    { day: null, attendees_joined: 5012, profiles_completed: 1253, requests_sent: 8, requests_accepted: 5, meetings_booked: 2002, meetings_held: 1001 },
  ]);

  it("writes counts with thousands separators", () => {
    const html = renderToStaticMarkup(<KpiGrid figures={big.total} />);
    expect(html).toContain(">5,012</dd>");
    expect(html).toContain(">1,253</dd>");
    expect(html).toContain(">2,002</dd>");
    expect(html).toContain("of 2,002 booked");
    expect(html).not.toMatch(/>(5012|2002|1253)</);
  });

  it("writes percentages with one decimal place: 62.5%", () => {
    const html = renderToStaticMarkup(<KpiGrid figures={big.total} />);
    expect(html).toContain(">62.5%</dd>"); // 5 of 8 requests accepted
    expect(html).toContain("5 of 8 requests accepted");
    expect(html).toContain("25.0% of joined attendees"); // 1,253 of 5,012 = 25.0%
  });

  it("uses a description list whose cards hold only terms and values (screen readers read 'label: value')", () => {
    const html = renderToStaticMarkup(<KpiGrid figures={big.total} />);
    expect(html.startsWith("<dl ")).toBe(true);
    // every <dt> and <dd> sits directly in a card <div> that sits directly in the <dl>
    expect(html).not.toMatch(/<dl[^>]*><div[^>]*><div/);
    expect(html).not.toMatch(/<p[\s>]/); // no paragraphs (the icons' <path> elements are fine)
    expect(html.match(/<dt/g)).toHaveLength(6);
  });

  it("stacks on a phone: one column below 420 px, two, then three on wide screens", () => {
    const html = renderToStaticMarkup(<KpiGrid figures={big.total} />);
    expect(html).toContain("grid-cols-1");
    expect(html).toContain("min-[420px]:grid-cols-2");
    expect(html).toContain("lg:grid-cols-3");
  });
});

describe("DayChart", () => {
  const withMeetings = parseEventDashboard([
    { day: null, attendees_joined: 10, profiles_completed: 0, requests_sent: 5, requests_accepted: 2, meetings_booked: 8, meetings_held: 5 },
    { day: "2026-12-10", attendees_joined: 10, profiles_completed: 0, requests_sent: 5, requests_accepted: 2, meetings_booked: 8, meetings_held: 5 },
    { day: "2026-12-11", attendees_joined: 10, profiles_completed: 0, requests_sent: 0, requests_accepted: 0, meetings_booked: 0, meetings_held: 0 },
  ]);

  it("has a title, an explanation and a text label and number for every bar (not colour alone)", () => {
    const html = renderToStaticMarkup(<DayChart days={withMeetings.days} />);
    expect(html).toContain("<figure");
    expect(html).toContain("Meetings by day");
    expect(html).toContain("Thu, Dec 10, 2026");
    expect(html).toContain("62.5% held"); // 5 of 8
    expect(html).toContain("No meetings"); // Dec 11
    expect(html.match(/>Booked</g)).toHaveLength(2);
    expect(html.match(/>Held</g)).toHaveLength(2);
    expect(html).toContain(">8</span>");
    expect(html).toContain(">5</span>");
  });

  it("tells booked from held by shape (outlined versus solid) and says so in words", () => {
    const html = renderToStaticMarkup(<DayChart days={withMeetings.days} />);
    expect(html).toContain("Outlined bar: meetings booked");
    expect(html).toContain("Solid bar: meetings held");
    expect(html).toContain("border-2 border-chart-4"); // outlined, neutral grey
    expect(html).toContain("bg-brand"); // solid, the brand blue
  });

  it("hides the bars from screen readers (the text says the same) and points to the table", () => {
    const html = renderToStaticMarkup(<DayChart days={withMeetings.days} />);
    expect(html.match(/aria-hidden="true"/g)?.length).toBeGreaterThanOrEqual(4);
    expect(html).toContain("The table below has the same figures");
    expect(html).toContain('aria-labelledby="day-chart-title"');
  });

  it("scales bars to the busiest day and never draws a nonzero value as an empty bar", () => {
    const rows = parseEventDashboard([
      { day: null, attendees_joined: 0, profiles_completed: 0, requests_sent: 0, requests_accepted: 0, meetings_booked: 1001, meetings_held: 1 },
      { day: "2026-12-10", attendees_joined: 0, profiles_completed: 0, requests_sent: 0, requests_accepted: 0, meetings_booked: 1001, meetings_held: 1 },
    ]);
    const html = renderToStaticMarkup(<DayChart days={rows.days} />);
    expect(html).toContain("width:100%");
    expect(html).toContain("width:2%"); // 1 of 1,001 is still visible
    expect(html).toContain(">1,001</span>");
  });

  it("says so instead of drawing empty bars when nothing is booked", () => {
    const empty = parseEventDashboard([
      { day: null, attendees_joined: 3, profiles_completed: 0, requests_sent: 0, requests_accepted: 0, meetings_booked: 0, meetings_held: 0 },
      { day: "2026-12-10", attendees_joined: 3, profiles_completed: 0, requests_sent: 0, requests_accepted: 0, meetings_booked: 0, meetings_held: 0 },
    ]);
    const html = renderToStaticMarkup(<DayChart days={empty.days} />);
    expect(html).toContain("No meetings are booked yet");
    expect(html).not.toContain("<ul");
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

  it("scrolls inside a labelled region that takes keyboard focus", () => {
    const html = renderToStaticMarkup(<DayTable total={dashboard.total} days={dashboard.days} selectedDay={null} />);
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-label="Dashboard figures by event day"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain("overflow-x-auto");
  });

  it("writes counts with thousands separators", () => {
    const big = parseEventDashboard([
      { day: null, attendees_joined: 5012, profiles_completed: 0, requests_sent: 1250, requests_accepted: 625, meetings_booked: 2002, meetings_held: 0 },
    ]);
    const html = renderToStaticMarkup(<DayTable total={big.total} days={[]} selectedDay={null} />);
    expect(html).toContain(">5,012<");
    expect(html).toContain(">1,250<");
    expect(html).toContain(">50.0%<");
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
