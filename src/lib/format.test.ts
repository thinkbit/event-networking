import { describe, expect, it } from "vitest";

import { formatEventDates, initials } from "./format";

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
