import { describe, expect, it } from "vitest";

import {
  MEETINGS_PAGE_SIZE,
  canMarkOutcome,
  eventDays,
  hasActiveFilters,
  isMeetingOutcome,
  meetingTimeLabel,
  meetingsHref,
  outcomeOptions,
  pageCount,
  parseMeetingRows,
  parseMeetingsQuery,
} from "./meetings";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const LOC = "91000000-0000-4000-8000-000000000001";
const GROUP = "f0000000-0000-4000-8000-000000000001";

describe("outcome rules (mirror networking.mark_meeting_outcome)", () => {
  it("scheduled meetings can be marked held or no_show", () => {
    expect(canMarkOutcome("scheduled", "held")).toBe(true);
    expect(canMarkOutcome("scheduled", "no_show")).toBe(true);
  });

  it("held and no_show can be corrected to each other, not repeated", () => {
    expect(canMarkOutcome("held", "no_show")).toBe(true);
    expect(canMarkOutcome("no_show", "held")).toBe(true);
    expect(canMarkOutcome("held", "held")).toBe(false);
    expect(canMarkOutcome("no_show", "no_show")).toBe(false);
  });

  it("a cancelled meeting cannot be marked", () => {
    expect(canMarkOutcome("cancelled", "held")).toBe(false);
    expect(canMarkOutcome("cancelled", "no_show")).toBe(false);
    expect(outcomeOptions("cancelled")).toEqual([]);
  });

  it("lists the outcomes still available", () => {
    expect(outcomeOptions("scheduled")).toEqual(["held", "no_show"]);
    expect(outcomeOptions("held")).toEqual(["no_show"]);
    expect(outcomeOptions("no_show")).toEqual(["held"]);
  });

  it("recognizes outcomes", () => {
    expect(isMeetingOutcome("held")).toBe(true);
    expect(isMeetingOutcome("no_show")).toBe(true);
    expect(isMeetingOutcome("cancelled")).toBe(false);
    expect(isMeetingOutcome("scheduled")).toBe(false);
    expect(isMeetingOutcome(undefined)).toBe(false);
  });
});

describe("parseMeetingsQuery", () => {
  it("reads valid filters", () => {
    expect(
      parseMeetingsQuery({ event: EVENT, day: "2026-12-10", status: "no_show", location: LOC, group: GROUP, page: "3" }),
    ).toEqual({ eventId: EVENT, filters: { day: "2026-12-10", status: "no_show", location: LOC, group: GROUP, page: 3 } });
  });

  it("defaults to no filters and page 1", () => {
    expect(parseMeetingsQuery({})).toEqual({
      eventId: null,
      filters: { day: null, status: null, location: null, group: null, page: 1 },
    });
  });

  it("ignores each invalid value on its own", () => {
    const q = parseMeetingsQuery({
      event: "nope", day: "2026-02-30", status: "done", location: "1; drop table", group: ["a", "b"], page: "0",
    });
    expect(q.eventId).toBeNull();
    expect(q.filters).toEqual({ day: null, status: null, location: null, group: null, page: 1 });
    expect(parseMeetingsQuery({ event: EVENT, status: "bogus" })).toMatchObject({ eventId: EVENT, filters: { status: null } });
  });

  it("bounds and sanitizes the page", () => {
    expect(parseMeetingsQuery({ page: "-2" }).filters.page).toBe(1);
    expect(parseMeetingsQuery({ page: "2.5" }).filters.page).toBe(1);
    expect(parseMeetingsQuery({ page: "abc" }).filters.page).toBe(1);
    expect(parseMeetingsQuery({ page: "99999999" }).filters.page).toBe(1);
    expect(parseMeetingsQuery({ page: " 4 " }).filters.page).toBe(4);
  });

  it("lowercases uuids", () => {
    expect(parseMeetingsQuery({ event: EVENT.toUpperCase(), location: LOC.toUpperCase() })).toMatchObject({
      eventId: EVENT,
      filters: { location: LOC },
    });
  });
});

describe("meetingsHref / hasActiveFilters", () => {
  it("builds links with only the set values", () => {
    expect(meetingsHref(EVENT)).toBe(`/organize/meetings?event=${EVENT}`);
    expect(meetingsHref(EVENT, { day: "2026-12-10", status: "held", page: 2 })).toBe(
      `/organize/meetings?event=${EVENT}&day=2026-12-10&status=held&page=2`,
    );
    expect(meetingsHref(EVENT, { page: 1 })).toBe(`/organize/meetings?event=${EVENT}`);
  });

  it("knows when a filter is active (the page alone is not a filter)", () => {
    expect(hasActiveFilters({ day: null, status: null, location: null, group: null, page: 4 })).toBe(false);
    expect(hasActiveFilters({ day: null, status: "held", location: null, group: null, page: 1 })).toBe(true);
    expect(hasActiveFilters({ day: null, status: null, location: null, group: GROUP, page: 1 })).toBe(true);
  });
});

describe("pageCount / eventDays", () => {
  it("counts pages", () => {
    expect(pageCount(0)).toBe(1);
    expect(pageCount(1)).toBe(1);
    expect(pageCount(MEETINGS_PAGE_SIZE)).toBe(1);
    expect(pageCount(MEETINGS_PAGE_SIZE + 1)).toBe(2);
    expect(pageCount(100, 10)).toBe(10);
  });

  it("lists every event day, inclusive", () => {
    expect(eventDays("2026-12-10", "2026-12-11")).toEqual(["2026-12-10", "2026-12-11"]);
    expect(eventDays("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(eventDays("2026-12-10", "2026-12-10")).toEqual(["2026-12-10"]);
  });

  it("returns nothing for bad or reversed dates and caps long ranges", () => {
    expect(eventDays("soon", "2026-12-11")).toEqual([]);
    expect(eventDays("2026-12-11", "2026-12-10")).toEqual([]);
    expect(eventDays("2026-01-01", "2026-12-31", 7)).toHaveLength(7);
  });
});

describe("parseMeetingRows", () => {
  const row = {
    meeting_id: "10000000-0000-4000-8000-000000000001",
    day: "2026-12-10",
    starts_at: "2026-12-10T01:00:00+00:00",
    ends_at: "2026-12-10T01:15:00+00:00",
    location_id: LOC,
    location_name: "Table 1",
    status: "scheduled",
    attendee_a_id: "c0000000-0000-4000-8000-000000000001",
    attendee_a_name: "Sample Attendee 01",
    attendee_a_company: "Sample Retail Corp",
    attendee_a_group: "Buyer",
    attendee_b_id: "c0000000-0000-4000-8000-000000000002",
    attendee_b_name: "Sample Attendee 02",
    attendee_b_company: null,
    attendee_b_group: null,
    booked_at: "2026-12-09T08:00:00+00:00",
    total_count: 37,
  };

  it("maps rows and takes the total from total_count", () => {
    const { rows, total } = parseMeetingRows([row]);
    expect(total).toBe(37);
    expect(rows[0]).toMatchObject({
      id: row.meeting_id,
      day: "2026-12-10",
      locationName: "Table 1",
      status: "scheduled",
      a: { name: "Sample Attendee 01", group: "Buyer" },
      b: { name: "Sample Attendee 02", company: null },
    });
  });

  it("returns no rows and total 0 for an empty result", () => {
    expect(parseMeetingRows([])).toEqual({ rows: [], total: 0 });
  });

  it("rejects malformed data", () => {
    expect(() => parseMeetingRows(null)).toThrow();
    expect(() => parseMeetingRows([{ ...row, status: "done" }])).toThrow();
    expect(() => parseMeetingRows([{ ...row, day: "10 Dec" }])).toThrow();
  });

  it("formats the slot in the event time zone", () => {
    expect(meetingTimeLabel({ startsAt: row.starts_at, endsAt: row.ends_at }, "Asia/Manila")).toBe("09:00–09:15");
    expect(meetingTimeLabel({ startsAt: row.starts_at, endsAt: row.ends_at }, "UTC")).toBe("01:00–01:15");
  });
});
