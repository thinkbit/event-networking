import { describe, expect, it } from "vitest";

import {
  findConflicts,
  formatLocalTime,
  formatSlotLabel,
  generateSlots,
  isBusy,
  localDay,
  overlaps,
  timeZoneOffsetMinutes,
  zonedTimeToUtc,
  type TimeRange,
} from "./slots";

const range = (start: string, end: string): TimeRange => ({ startsAt: new Date(start), endsAt: new Date(end) });
const labels = (slots: TimeRange[]) => slots.map((s) => formatSlotLabel(s));

describe("zonedTimeToUtc / localDay / formatLocalTime (Asia/Manila)", () => {
  it("converts Manila wall time to UTC (+08:00, no DST)", () => {
    expect(zonedTimeToUtc("2026-12-10", "09:00").toISOString()).toBe("2026-12-10T01:00:00.000Z");
    expect(zonedTimeToUtc("2026-06-10", "09:00").toISOString()).toBe("2026-06-10T01:00:00.000Z");
    expect(timeZoneOffsetMinutes(new Date("2026-12-10T01:00:00Z"))).toBe(480);
  });

  it("handles early-morning Manila times that are the previous UTC day", () => {
    const instant = zonedTimeToUtc("2026-12-10", "07:00");
    expect(instant.toISOString()).toBe("2026-12-09T23:00:00.000Z");
    expect(localDay(instant)).toBe("2026-12-10");
    expect(formatLocalTime(instant)).toBe("07:00");
  });

  it("supports other zones, including DST", () => {
    expect(zonedTimeToUtc("2026-07-01", "09:00", "America/New_York").toISOString()).toBe("2026-07-01T13:00:00.000Z");
    expect(zonedTimeToUtc("2026-01-15", "09:00", "America/New_York").toISOString()).toBe("2026-01-15T14:00:00.000Z");
  });

  it("rejects malformed input", () => {
    expect(() => zonedTimeToUtc("2026-13-01", "09:00")).toThrow(RangeError);
    expect(() => zonedTimeToUtc("2026-02-30", "09:00")).toThrow(RangeError);
    expect(() => zonedTimeToUtc("2026-12-10", "24:00")).toThrow(RangeError);
    expect(() => zonedTimeToUtc("10/12/2026", "09:00")).toThrow(RangeError);
  });
});

describe("generateSlots", () => {
  const day = "2026-12-10";
  const at = (time: string) => zonedTimeToUtc(day, time);

  it("splits a window into equal slots", () => {
    const slots = generateSlots({ startAt: at("09:00"), endAt: at("10:00"), slotMinutes: 15 });
    expect(labels(slots)).toEqual(["09:00–09:15", "09:15–09:30", "09:30–09:45", "09:45–10:00"]);
    expect(slots[0].startsAt.toISOString()).toBe("2026-12-10T01:00:00.000Z");
  });

  it("drops a trailing partial slot", () => {
    const slots = generateSlots({ startAt: at("09:00"), endAt: at("10:00"), slotMinutes: 25 });
    expect(labels(slots)).toEqual(["09:00–09:25", "09:25–09:50"]);
  });

  it("skips breaks and restarts at the break end (same as the seed window)", () => {
    const slots = generateSlots({
      startAt: "2026-12-10T09:00:00+08:00",
      endAt: "2026-12-10T12:00:00+08:00",
      slotMinutes: 15,
      breaks: [{ startAt: "2026-12-10T10:30:00+08:00", endAt: "2026-12-10T10:45:00+08:00" }],
    });
    expect(slots).toHaveLength(11);
    expect(labels(slots)).toContain("10:15–10:30");
    expect(labels(slots)).not.toContain("10:30–10:45");
    expect(labels(slots)).toContain("10:45–11:00");
  });

  it("realigns after a break that does not fall on a slot boundary", () => {
    const slots = generateSlots({
      startAt: at("09:00"),
      endAt: at("10:00"),
      slotMinutes: 20,
      breaks: [{ startAt: at("09:30"), endAt: at("09:40") }],
    });
    expect(labels(slots)).toEqual(["09:00–09:20", "09:40–10:00"]);
  });

  it("returns no slots when a break covers the whole window", () => {
    const slots = generateSlots({
      startAt: at("09:00"),
      endAt: at("10:00"),
      slotMinutes: 15,
      breaks: [{ startAt: at("08:00"), endAt: at("11:00") }],
    });
    expect(slots).toEqual([]);
  });

  it("never produces overlapping slots", () => {
    const slots = generateSlots({ startAt: at("08:00"), endAt: at("18:00"), slotMinutes: 30 });
    expect(slots).toHaveLength(20);
    expect(findConflicts(slots)).toEqual([]);
  });

  it("validates input", () => {
    expect(() => generateSlots({ startAt: at("09:00"), endAt: at("09:00"), slotMinutes: 15 })).toThrow(RangeError);
    expect(() => generateSlots({ startAt: at("10:00"), endAt: at("09:00"), slotMinutes: 15 })).toThrow(RangeError);
    expect(() => generateSlots({ startAt: at("09:00"), endAt: at("10:00"), slotMinutes: 4 })).toThrow(RangeError);
    expect(() => generateSlots({ startAt: at("09:00"), endAt: at("10:00"), slotMinutes: 15.5 })).toThrow(RangeError);
    expect(() => generateSlots({ startAt: "nope", endAt: at("10:00"), slotMinutes: 15 })).toThrow(RangeError);
    expect(() =>
      generateSlots({ startAt: at("09:00"), endAt: at("10:00"), slotMinutes: 15, breaks: [{ startAt: at("09:30"), endAt: at("09:30") }] }),
    ).toThrow(RangeError);
  });
});

describe("overlaps / findConflicts / isBusy", () => {
  const a = range("2026-12-10T01:00:00Z", "2026-12-10T01:15:00Z");
  const b = range("2026-12-10T01:15:00Z", "2026-12-10T01:30:00Z");
  const c = range("2026-12-10T01:10:00Z", "2026-12-10T01:20:00Z");

  it("treats touching ranges as not overlapping", () => {
    expect(overlaps(a, b)).toBe(false);
    expect(overlaps(a, c)).toBe(true);
    expect(overlaps(c, b)).toBe(true);
  });

  it("lists every overlapping pair, earlier first", () => {
    expect(findConflicts([b, c, a])).toEqual([
      [a, c],
      [c, b],
    ]);
    expect(findConflicts([a, b])).toEqual([]);
  });

  it("detects a busy range", () => {
    expect(isBusy(c, [a])).toBe(true);
    expect(isBusy(b, [a])).toBe(false);
  });
});
