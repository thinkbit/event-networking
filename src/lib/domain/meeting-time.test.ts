import { describe, expect, it } from "vitest";

import { durationMinutes, formatAtAGlance, formatClockTime, formatTimeRange } from "./meeting-time";

// Dec 10 2026 in Asia/Manila (UTC+8): 01:15 UTC = 9:15 AM.
const NINE_FIFTEEN = "2026-12-10T01:15:00Z";
const NINE_THIRTY = "2026-12-10T01:30:00Z";

describe("formatClockTime", () => {
  it("shows a 12-hour time without a leading zero, in the event time zone", () => {
    expect(formatClockTime(NINE_FIFTEEN, "Asia/Manila")).toBe("9:15 AM");
    expect(formatClockTime(new Date("2026-12-10T05:00:00Z"), "Asia/Manila")).toBe("1:00 PM");
    expect(formatClockTime(NINE_FIFTEEN, "UTC")).toBe("1:15 AM");
  });

  it("uses Asia/Manila by default", () => {
    expect(formatClockTime(NINE_FIFTEEN)).toBe("9:15 AM");
  });

  it("says 12:00 PM for noon and 12:00 AM for midnight", () => {
    expect(formatClockTime("2026-12-10T04:00:00Z", "Asia/Manila")).toBe("12:00 PM");
    expect(formatClockTime("2026-12-10T16:00:00Z", "Asia/Manila")).toBe("12:00 AM");
  });

  it("never contains a narrow or non-breaking space (same text in Node, browsers and tests)", () => {
    expect(formatClockTime(NINE_FIFTEEN, "Asia/Manila")).not.toMatch(/[  ]/);
    expect(formatTimeRange(NINE_FIFTEEN, NINE_THIRTY, "Asia/Manila")).not.toMatch(/[  ]/);
  });
});

describe("formatTimeRange", () => {
  it("names AM or PM once when both ends share it", () => {
    expect(formatTimeRange(NINE_FIFTEEN, NINE_THIRTY, "Asia/Manila")).toBe("9:15–9:30 AM");
    expect(formatTimeRange("2026-12-11T05:00:00Z", "2026-12-11T05:20:00Z", "Asia/Manila")).toBe("1:00–1:20 PM");
  });

  it("names both when the meeting crosses noon or midnight", () => {
    expect(formatTimeRange("2026-12-10T03:45:00Z", "2026-12-10T04:15:00Z", "Asia/Manila")).toBe("11:45 AM–12:15 PM");
    expect(formatTimeRange("2026-12-10T15:45:00Z", "2026-12-10T16:15:00Z", "Asia/Manila")).toBe("11:45 PM–12:15 AM");
  });

  it("accepts Date objects as well as ISO strings", () => {
    expect(formatTimeRange(new Date(NINE_FIFTEEN), new Date(NINE_THIRTY), "Asia/Manila")).toBe("9:15–9:30 AM");
  });
});

describe("formatAtAGlance", () => {
  it("puts the start time and the table side by side, as the agenda headline", () => {
    expect(formatAtAGlance(NINE_FIFTEEN, "Table 4", "Asia/Manila")).toBe("9:15 AM · Table 4");
    expect(formatAtAGlance("2026-12-11T05:00:00Z", "Sponsor Booth A", "Asia/Manila")).toBe("1:00 PM · Sponsor Booth A");
  });
});

describe("durationMinutes", () => {
  it("counts whole minutes", () => {
    expect(durationMinutes(NINE_FIFTEEN, NINE_THIRTY)).toBe(15);
    expect(durationMinutes("2026-12-11T05:00:00Z", "2026-12-11T05:20:00Z")).toBe(20);
  });
});
