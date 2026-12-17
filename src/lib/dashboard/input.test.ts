import { describe, expect, it } from "vitest";

import { dashboardHref, parseDashboardQuery } from "./input";

const EVENT = "e0000000-0000-4000-8000-000000000001";

describe("parseDashboardQuery", () => {
  it("reads a valid event and day", () => {
    expect(parseDashboardQuery({ event: EVENT, day: "2026-12-10" })).toEqual({ eventId: EVENT, day: "2026-12-10" });
  });

  it("returns nulls when nothing is given", () => {
    expect(parseDashboardQuery({})).toEqual({ eventId: null, day: null });
  });

  it("lowercases and trims the event id", () => {
    expect(parseDashboardQuery({ event: `  ${EVENT.toUpperCase()} ` }).eventId).toBe(EVENT);
  });

  it("ignores values that are not a uuid or a real date", () => {
    expect(parseDashboardQuery({ event: "1; drop table events", day: "tomorrow" })).toEqual({ eventId: null, day: null });
    expect(parseDashboardQuery({ event: "not-a-uuid" }).eventId).toBeNull();
    expect(parseDashboardQuery({ day: "2026-02-30" }).day).toBeNull();
    expect(parseDashboardQuery({ day: "2026-12-10T00:00:00Z" }).day).toBeNull();
  });

  it("validates each field on its own", () => {
    expect(parseDashboardQuery({ event: EVENT, day: "nope" })).toEqual({ eventId: EVENT, day: null });
    expect(parseDashboardQuery({ event: "nope", day: "2026-12-10" })).toEqual({ eventId: null, day: "2026-12-10" });
  });

  it("ignores repeated parameters", () => {
    expect(parseDashboardQuery({ event: [EVENT, EVENT], day: ["2026-12-10"] })).toEqual({ eventId: null, day: null });
  });
});

describe("dashboardHref", () => {
  it("builds the event link, with or without a day", () => {
    expect(dashboardHref(EVENT, null)).toBe(`/organize?event=${EVENT}`);
    expect(dashboardHref(EVENT, "2026-12-10")).toBe(`/organize?event=${EVENT}&day=2026-12-10`);
  });
});
