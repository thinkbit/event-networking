import { describe, expect, it } from "vitest";

import { canChangeMeeting, groupAgendaByDay, splitAgenda, type AgendaMeeting } from "./agenda";

const meeting = (overrides: Partial<AgendaMeeting>): AgendaMeeting => ({
  id: "m1",
  slotId: "s1",
  startsAt: "2026-12-10T01:00:00Z", // 09:00 in Asia/Manila
  endsAt: "2026-12-10T01:15:00Z",
  locationName: "Table 1",
  status: "scheduled",
  otherId: "c0000000-0000-4000-8000-000000000002",
  otherName: "Sample Attendee 02",
  ...overrides,
});

describe("canChangeMeeting", () => {
  it("only a scheduled meeting can be cancelled or moved", () => {
    expect(canChangeMeeting("scheduled")).toBe(true);
    for (const status of ["cancelled", "held", "no_show"] as const) expect(canChangeMeeting(status)).toBe(false);
  });
});

describe("splitAgenda", () => {
  it("separates scheduled and cancelled meetings and drops the rest", () => {
    const { scheduled, cancelled } = splitAgenda([
      meeting({ id: "a" }),
      meeting({ id: "b", status: "cancelled" }),
      meeting({ id: "c", status: "held" }),
    ]);
    expect(scheduled.map((m) => m.id)).toEqual(["a"]);
    expect(cancelled.map((m) => m.id)).toEqual(["b"]);
  });
});

describe("groupAgendaByDay", () => {
  it("groups by the event's local day, with time, table and the other person, soonest first", () => {
    const days = groupAgendaByDay(
      [
        meeting({ id: "late", startsAt: "2026-12-10T03:00:00Z", endsAt: "2026-12-10T03:15:00Z", locationName: "Table 2" }),
        meeting({ id: "next-day", startsAt: "2026-12-11T05:00:00Z", endsAt: "2026-12-11T05:15:00Z" }),
        meeting({ id: "early" }),
      ],
      "Asia/Manila",
    );
    expect(days.map((d) => d.day)).toEqual(["2026-12-10", "2026-12-11"]);
    expect(days[0]?.label).toBe("Thu 10 Dec");
    expect(days[0]?.meetings.map((m) => [m.id, m.timeLabel, m.locationName, m.otherName])).toEqual([
      ["early", "9:00–9:15 AM", "Table 1", "Sample Attendee 02"],
      ["late", "11:00–11:15 AM", "Table 2", "Sample Attendee 02"],
    ]);
    expect(days[1]?.meetings[0]?.timeLabel).toBe("1:00–1:15 PM");
  });

  it("gives each meeting an at-a-glance headline, start, end and length in the event time zone (NET-06-4)", () => {
    const [day] = groupAgendaByDay([meeting({ startsAt: "2026-12-10T01:15:00Z", endsAt: "2026-12-10T01:30:00Z", locationName: "Table 4" })], "Asia/Manila");
    const entry = day?.meetings[0];
    expect(entry?.glanceLabel).toBe("9:15 AM · Table 4");
    expect(entry?.startLabel).toBe("9:15 AM");
    expect(entry?.endLabel).toBe("9:30 AM");
    expect(entry?.minutes).toBe(15);
    // Same instant, other event time zone: the label follows the event, not the server.
    expect(groupAgendaByDay([meeting({ startsAt: "2026-12-10T01:15:00Z", locationName: "Table 4" })], "UTC")[0]?.meetings[0]?.glanceLabel).toBe(
      "1:15 AM · Table 4",
    );
  });

  it("uses the event time zone for the day, not UTC", () => {
    const late = meeting({ startsAt: "2026-12-10T17:00:00Z", endsAt: "2026-12-10T17:15:00Z" }); // 01:00 on Dec 11 in Manila
    expect(groupAgendaByDay([late], "Asia/Manila")[0]?.day).toBe("2026-12-11");
    expect(groupAgendaByDay([late], "UTC")[0]?.day).toBe("2026-12-10");
  });

  it("returns nothing for an empty agenda and does not change its input", () => {
    expect(groupAgendaByDay([])).toEqual([]);
    const input = [meeting({ id: "b", startsAt: "2026-12-10T03:00:00Z" }), meeting({ id: "a" })];
    groupAgendaByDay(input);
    expect(input.map((m) => m.id)).toEqual(["b", "a"]);
  });
});
