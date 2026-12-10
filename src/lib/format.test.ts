import { describe, expect, it } from "vitest";

import { formatEventDateTime, formatEventDates, formatEventDay, formatEventDayRange, initials } from "./format";

describe("formatEventDates", () => {
  it("formats one day, a range in one year and a range across years", () => {
    expect(formatEventDates("2026-12-10", "2026-12-10")).toBe("Dec 10, 2026");
    expect(formatEventDates("2026-12-10", "2026-12-11")).toBe("Dec 10 – Dec 11, 2026");
    expect(formatEventDates("2026-12-30", "2027-01-02")).toBe("Dec 30, 2026 – Jan 2, 2027");
  });

  it("returns the input for something that is not a date", () => {
    expect(formatEventDates("soon", "later")).toBe("soon");
  });
});

describe("initials", () => {
  it("uses the first letters of the first two words", () => {
    expect(initials("Sample Attendee 01")).toBe("SA");
    expect(initials("  sample  ")).toBe("S");
    expect(initials("")).toBe("?");
  });
});

describe("formatEventDay / formatEventDayRange (day first)", () => {
  it("writes one day and ranges", () => {
    expect(formatEventDay("2026-12-10")).toBe("10 Dec 2026");
    expect(formatEventDayRange("2026-12-10", "2026-12-10")).toBe("10 Dec 2026");
    expect(formatEventDayRange("2026-12-10", "2026-12-11")).toBe("10 – 11 Dec 2026");
    expect(formatEventDayRange("2026-11-30", "2026-12-02")).toBe("30 Nov – 2 Dec 2026");
    expect(formatEventDayRange("2026-12-30", "2027-01-02")).toBe("30 Dec 2026 – 2 Jan 2027");
  });

  it("returns the input for text that is not a day", () => {
    expect(formatEventDay("soon")).toBe("soon");
    expect(formatEventDayRange("soon", "later")).toBe("soon");
  });
});

describe("formatEventDateTime (event time zone)", () => {
  it("shows the instant on the event's clock", () => {
    expect(formatEventDateTime("2026-12-10T01:00:00Z", "Asia/Manila")).toBe("10 Dec 2026, 9:00 AM");
    expect(formatEventDateTime("2026-12-10T05:30:00Z", "Asia/Manila")).toBe("10 Dec 2026, 1:30 PM");
  });

  it("changes the day and hour with the zone, and handles midnight and noon", () => {
    expect(formatEventDateTime("2026-12-10T01:00:00Z", "America/Los_Angeles")).toBe("9 Dec 2026, 5:00 PM");
    expect(formatEventDateTime("2026-12-09T16:00:00Z", "Asia/Manila")).toBe("10 Dec 2026, 12:00 AM");
    expect(formatEventDateTime(new Date("2026-12-10T04:00:00Z"), "Asia/Manila")).toBe("10 Dec 2026, 12:00 PM");
  });

  it("uses a plain space before AM/PM", () => {
    expect(formatEventDateTime("2026-12-10T01:00:00Z", "Asia/Manila")).not.toMatch(/[  ]/);
  });

  it("returns the input for a bad instant or time zone", () => {
    expect(formatEventDateTime("not a date", "Asia/Manila")).toBe("not a date");
    expect(formatEventDateTime("2026-12-10T01:00:00Z", "Not/AZone")).toBe("2026-12-10T01:00:00Z");
  });
});
