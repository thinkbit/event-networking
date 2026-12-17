import { describe, expect, it } from "vitest";

import {
  LEFT_OUT_ITEMS,
  addDays,
  copiedItems,
  copyName,
  daysBetween,
  parseDuplicateInput,
  parseSkippedParam,
  planWindowDays,
  sameLengthEnd,
} from "@/lib/domain/event-duplicate";
import { EVENT_LIMITS } from "@/lib/domain/events";

const source = { startsOn: "2026-12-10", endsOn: "2026-12-11" };

describe("copyName", () => {
  it('adds " (copy)"', () => {
    expect(copyName("Sample Business Expo 2026")).toBe("Sample Business Expo 2026 (copy)");
    expect(copyName("  Sample Expo  ")).toBe("Sample Expo (copy)");
  });

  it("shortens a long name so the copy still fits the limit", () => {
    const long = "Sample ".repeat(30).trim();
    const name = copyName(long);
    expect([...name].length).toBeLessThanOrEqual(EVENT_LIMITS.name);
    expect(name.endsWith(" (copy)")).toBe(true);
    expect(parseDuplicateInput({ name, startsOn: "2027-01-01", endsOn: "2027-01-01" }).ok).toBe(true);
  });
});

describe("date helpers", () => {
  it("counts days across months, years and leap days", () => {
    expect(daysBetween("2026-12-10", "2027-12-10")).toBe(365);
    expect(daysBetween("2027-12-10", "2028-12-10")).toBe(366);
    expect(daysBetween("2026-12-10", "2026-12-01")).toBe(-9);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
  });

  it("suggests an end date with the same length as the original", () => {
    expect(sameLengthEnd(source, "2027-03-05")).toBe("2027-03-06");
    expect(sameLengthEnd({ startsOn: "2026-12-10", endsOn: "2026-12-10" }, "2027-03-05")).toBe("2027-03-05");
    expect(sameLengthEnd(source, "")).toBeNull();
    expect(sameLengthEnd(source, "2027-02-30")).toBeNull();
  });
});

describe("planWindowDays (mirrors duplicate_event)", () => {
  const days = ["2026-12-10", "2026-12-11"];

  it("moves every window by the start-date shift", () => {
    expect(planWindowDays(source, days, "2027-12-10", "2027-12-11")).toEqual({ kept: ["2027-12-10", "2027-12-11"], skipped: [] });
    expect(planWindowDays(source, days, "2026-11-02", "2026-11-03")).toEqual({ kept: ["2026-11-02", "2026-11-03"], skipped: [] });
  });

  it("leaves out windows that land outside the new dates", () => {
    expect(planWindowDays(source, days, "2027-03-01", "2027-03-01")).toEqual({ kept: ["2027-03-01"], skipped: ["2027-03-02"] });
  });

  it("keeps nothing when the dates are blank, invalid or reversed", () => {
    expect(planWindowDays(source, days, "", "").kept).toEqual([]);
    expect(planWindowDays(source, days, "2027-03-02", "2027-03-01").kept).toEqual([]);
  });
});

describe("parseDuplicateInput", () => {
  const valid = { name: "Sample Expo 2027", startsOn: "2027-03-01", endsOn: "2027-03-02" };

  it("accepts a name and dates", () => {
    expect(parseDuplicateInput(valid)).toEqual({ ok: true, data: valid });
  });

  it("requires the dates (they start blank on the form)", () => {
    const result = parseDuplicateInput({ ...valid, startsOn: "", endsOn: "" });
    expect(result).toEqual({ ok: false, errors: { startsOn: "Start date is required.", endsOn: "End date is required." } });
  });

  it("rejects bad and reversed dates", () => {
    expect(parseDuplicateInput({ ...valid, startsOn: "2027-02-30" })).toMatchObject({ ok: false, errors: { startsOn: "Start date must be a valid date." } });
    expect(parseDuplicateInput({ ...valid, endsOn: "2027-02-01" })).toMatchObject({
      ok: false,
      errors: { endsOn: "The end date cannot be before the start date." },
    });
    expect(parseDuplicateInput({ ...valid, startsOn: "2027-03-01' or '1'='1" }).ok).toBe(false);
  });

  it("validates the name", () => {
    expect(parseDuplicateInput({ ...valid, name: "   " })).toMatchObject({ ok: false, errors: { name: "Event name is required." } });
    expect(parseDuplicateInput({ ...valid, name: "x".repeat(EVENT_LIMITS.name + 1) }).ok).toBe(false);
    expect(parseDuplicateInput({ ...valid, name: "Sample\nExpo" }).ok).toBe(false);
  });

  it("ignores extra fields such as a status or org from a crafted request", () => {
    const result = parseDuplicateInput({ ...valid, status: "open", orgId: "x" } as unknown as typeof valid);
    expect(result.ok && Object.keys(result.data).sort()).toEqual(["endsOn", "name", "startsOn"]);
  });
});

describe("what is copied and what is left out", () => {
  it("lists every copied part, with counts", () => {
    const items = copiedItems({ tagCategories: 2, tags: 10, groups: 4, groupRules: 8, locations: 5, windows: 1 });
    expect(items).toEqual([
      "Name, description, venue, time zone and join mode",
      "2 tag categories and 10 tags",
      "4 attendee groups and 8 group rules",
      "5 locations",
      "1 meeting window (moved to the new dates; slots are made again)",
    ]);
  });

  it("names what is never copied", () => {
    const text = LEFT_OUT_ITEMS.join(" ");
    for (const word of ["Attendees", "invite list", "Meeting requests", "meetings", "Messages", "contacts", "join code"]) {
      expect(text).toContain(word);
    }
  });
});

describe("parseSkippedParam (security pass)", () => {
  it("reads the small count the action sends", () => {
    expect(parseSkippedParam("1")).toBe(1);
    expect(parseSkippedParam("12")).toBe(12);
  });

  it("shows nothing for crafted values", () => {
    for (const value of ["Infinity", "1e9", "-1", "1.5", " 2", "9999", "<b>3</b>", ""]) {
      expect(parseSkippedParam(value), value).toBe(0);
    }
    expect(parseSkippedParam(["1", "2"])).toBe(0);
    expect(parseSkippedParam(undefined)).toBe(0);
  });
});
