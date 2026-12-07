import { describe, expect, it } from "vitest";

import { pickActiveEventId, type EventChoice } from "./active-event";

const events: EventChoice[] = [
  { id: "past", startsOn: "2026-01-10", status: "closed" },
  { id: "open-later", startsOn: "2027-02-01", status: "open" },
  { id: "open-soon", startsOn: "2026-12-10", status: "open" },
  { id: "draft", startsOn: "2027-03-04", status: "draft" },
];

describe("pickActiveEventId", () => {
  it("keeps a valid cookie choice", () => {
    expect(pickActiveEventId("draft", events)).toBe("draft");
  });

  it("ignores a cookie for an event the user cannot see", () => {
    expect(pickActiveEventId("someone-elses-event", events)).toBe("open-soon");
  });

  it("falls back to the most recent event when none is open", () => {
    const closed = events.filter((e) => e.status !== "open");
    expect(pickActiveEventId(null, closed)).toBe("draft");
  });

  it("returns null without events", () => {
    expect(pickActiveEventId("x", [])).toBeNull();
  });
});
