import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { groupAgendaByDay, type AgendaMeeting } from "@/lib/domain/agenda";
import { AgendaList } from "./agenda-list";

const meeting = (overrides: Partial<AgendaMeeting> = {}): AgendaMeeting => ({
  id: "20000000-0000-4000-8000-000000000001",
  slotId: "10000000-0000-4000-8000-000000000001",
  startsAt: "2026-12-10T01:00:00Z",
  endsAt: "2026-12-10T01:15:00Z",
  locationName: "Table 1",
  status: "scheduled",
  otherId: "c0000000-0000-4000-8000-000000000002",
  otherName: "Sample Attendee 02",
  ...overrides,
});

describe("AgendaList", () => {
  it("lists each meeting by day with its time, table and the other person", () => {
    const days = groupAgendaByDay(
      [meeting(), meeting({ id: "m2", startsAt: "2026-12-11T05:00:00Z", endsAt: "2026-12-11T05:15:00Z", locationName: "Table 3", otherName: "Sample Attendee 05" })],
      "Asia/Manila",
    );
    const html = renderToStaticMarkup(<AgendaList days={days} />);
    expect(html).toContain("Thu 10 Dec");
    expect(html).toContain("Fri 11 Dec");
    expect(html).toContain("9:00 AM · Table 1");
    expect(html).toContain("1:00 PM · Table 3");
    expect(html).toContain("9:00–9:15 AM");
    expect(html).toContain("1:00–1:15 PM");
    expect(html).toContain("Table 1");
    expect(html).toContain("Table 3");
    expect(html).toContain("Sample Attendee 02");
    expect(html).toContain("Sample Attendee 05");
    expect(html).toContain('href="/directory/c0000000-0000-4000-8000-000000000002"');
  });

  it("offers Cancel and Propose new time on every meeting, with labels that name the other person", () => {
    const html = renderToStaticMarkup(<AgendaList days={groupAgendaByDay([meeting()], "Asia/Manila")} />);
    expect(html).toContain('aria-label="Cancel the meeting with Sample Attendee 02"');
    expect(html).toContain('aria-label="Propose new time for the meeting with Sample Attendee 02"');
    expect(html).toContain('href="/agenda/20000000-0000-4000-8000-000000000001/reschedule"');
  });

  it("names each day as a labelled section", () => {
    const html = renderToStaticMarkup(<AgendaList days={groupAgendaByDay([meeting()], "Asia/Manila")} />);
    expect(html).toContain('aria-labelledby="day-2026-12-10"');
    expect(html).toContain('aria-label="Meetings on Thu 10 Dec"');
  });
});
