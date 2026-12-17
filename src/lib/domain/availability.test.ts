import { describe, expect, it } from "vitest";

import {
  availabilityErrorMessage,
  availabilityInput,
  buildAvailabilityDays,
  canToggleSlot,
  pickAvailabilityDay,
  slotAvailability,
  slotToggleText,
} from "./availability";

const slot = (id: string, startsAt: string, minutes = 15) => ({
  id,
  startsAt,
  endsAt: new Date(new Date(startsAt).getTime() + minutes * 60_000).toISOString(),
});

// Asia/Manila (+08): 01:00Z = 9:00 AM on Dec 10, next day 05:00Z = 1:00 PM on Dec 11.
const SLOTS = [
  slot("s3", "2026-12-10T01:30:00.000Z"),
  slot("s1", "2026-12-10T01:00:00.000Z"),
  slot("s2", "2026-12-10T01:15:00.000Z"),
  slot("s4", "2026-12-11T05:00:00.000Z"),
];

describe("slotAvailability", () => {
  it("is blocked when the attendee blocked it, even though attendee_busy_slots also lists it", () => {
    expect(slotAvailability("a", new Set(["a"]), new Set(["a"]))).toBe("blocked");
  });

  it("is busy (a meeting) when attendee_busy_slots lists it and it is not blocked", () => {
    expect(slotAvailability("a", new Set(), new Set(["a"]))).toBe("busy");
  });

  it("is open otherwise", () => {
    expect(slotAvailability("a", new Set(["b"]), new Set(["c"]))).toBe("open");
  });
});

describe("buildAvailabilityDays", () => {
  const days = buildAvailabilityDays(SLOTS, {
    blockedIds: ["s2"],
    busyIds: ["s2", "s3"],
    now: new Date("2026-12-10T01:10:00.000Z"),
    timeZone: "Asia/Manila",
  });

  it("groups slots by local day, soonest first", () => {
    expect(days.map((d) => d.day)).toEqual(["2026-12-10", "2026-12-11"]);
    expect(days.map((d) => d.label)).toEqual(["Thu 10 Dec", "Fri 11 Dec"]);
    expect(days[0].slots.map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
  });

  it("marks each slot open, blocked or busy and counts them per day", () => {
    expect(days[0].slots.map((s) => s.state)).toEqual(["open", "blocked", "busy"]);
    expect(days[0].counts).toEqual({ open: 1, blocked: 1, busy: 1 });
    expect(days[1].counts).toEqual({ open: 1, blocked: 0, busy: 0 });
  });

  it("labels times in the event time zone", () => {
    expect(days[0].slots[0].label).toBe("9:00–9:15 AM");
    expect(days[1].slots[0].label).toBe("1:00–1:15 PM");
  });

  it("marks slots that have started as past", () => {
    expect(days[0].slots.map((s) => s.past)).toEqual([true, false, false]);
  });

  it("returns nothing for an event without slots", () => {
    expect(buildAvailabilityDays([], { blockedIds: [], busyIds: [] })).toEqual([]);
  });
});

describe("canToggleSlot", () => {
  it("allows blocking an open slot and reopening a blocked one before they start", () => {
    expect(canToggleSlot({ state: "open", past: false })).toBe(true);
    expect(canToggleSlot({ state: "blocked", past: false })).toBe(true);
  });

  it("never offers a toggle on a slot with a meeting (cancel it first) or one that has started", () => {
    expect(canToggleSlot({ state: "busy", past: false })).toBe(false);
    expect(canToggleSlot({ state: "open", past: true })).toBe(false);
    expect(canToggleSlot({ state: "blocked", past: true })).toBe(false);
  });
});

describe("pickAvailabilityDay", () => {
  const days = buildAvailabilityDays(SLOTS, { blockedIds: [], busyIds: [], timeZone: "Asia/Manila" });

  it("uses the requested day when the event has it", () => {
    expect(pickAvailabilityDay(days, "2026-12-11", new Date("2026-12-10T00:00:00Z"), "Asia/Manila")).toBe("2026-12-11");
  });

  it("ignores unknown or malformed days and falls back to today", () => {
    expect(pickAvailabilityDay(days, "2027-01-01", new Date("2026-12-11T02:00:00Z"), "Asia/Manila")).toBe("2026-12-11");
    expect(pickAvailabilityDay(days, ["2026-12-11"], new Date("2026-12-10T02:00:00Z"), "Asia/Manila")).toBe("2026-12-10");
  });

  it("before the event shows the first day; after it, the first day too", () => {
    expect(pickAvailabilityDay(days, undefined, new Date("2026-11-01T00:00:00Z"), "Asia/Manila")).toBe("2026-12-10");
    expect(pickAvailabilityDay(days, undefined, new Date("2027-01-01T00:00:00Z"), "Asia/Manila")).toBe("2026-12-10");
  });

  it("uses the event time zone to decide what today is", () => {
    // 2026-12-10T17:00Z is already Dec 11 in Manila.
    expect(pickAvailabilityDay(days, undefined, new Date("2026-12-10T17:00:00Z"), "Asia/Manila")).toBe("2026-12-11");
  });

  it("is null without days", () => {
    expect(pickAvailabilityDay([], "2026-12-10")).toBeNull();
  });
});

describe("availabilityInput", () => {
  const SLOT = "10000000-0000-4000-8000-000000000001";

  it("accepts a slot id and the wanted state", () => {
    expect(availabilityInput.parse({ slotId: SLOT, blocked: "true" })).toEqual({ slotId: SLOT, blocked: true });
    expect(availabilityInput.parse({ slotId: SLOT, blocked: "false" })).toEqual({ slotId: SLOT, blocked: false });
  });

  it.each([
    [{ slotId: "1 or 1=1", blocked: "true" }],
    [{ slotId: SLOT, blocked: "yes" }],
    [{ slotId: "", blocked: "" }],
  ])("rejects %j", (value) => {
    expect(availabilityInput.safeParse(value).success).toBe(false);
  });
});

describe("availabilityErrorMessage", () => {
  it("tells the attendee to cancel the meeting first (NW020)", () => {
    expect(availabilityErrorMessage({ code: "NW020" })).toMatch(/cancel the meeting in your agenda first/i);
  });

  it("maps a slot of another event to a safe message and RLS to not allowed", () => {
    expect(availabilityErrorMessage({ code: "23503" })).toMatch(/not valid/);
    expect(availabilityErrorMessage({ code: "42501" })).toBe("You are not allowed to do this.");
  });

  it("never shows raw database messages", () => {
    expect(availabilityErrorMessage({ code: "XX000" })).toBe("Something went wrong. Please try again.");
  });
});

describe("slotToggleText (NET-05-4)", () => {
  const time = "Thu 17 Dec, 9:15–9:30 AM";
  // axe label-content-name-mismatch / WCAG 2.5.3: the visible text is part of the accessible name.
  const normalize = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const cases = [
    { blocked: false, pending: false },
    { blocked: true, pending: false },
    { blocked: false, pending: true },
    { blocked: true, pending: true },
  ];

  it.each(cases)("puts the visible text first in the accessible name (blocked $blocked, pending $pending)", ({ blocked, pending }) => {
    const { text, name } = slotToggleText(time, blocked, pending);
    expect(normalize(name).startsWith(normalize(text))).toBe(true);
    expect(name).toContain(time);
  });

  it("says Block on an open slot and Make available on a blocked one", () => {
    expect(slotToggleText(time, false)).toEqual({ text: "Block", name: `Block ${time}: I cannot meet then` });
    expect(slotToggleText(time, true)).toEqual({ text: "Make available", name: `Make available: ${time}` });
  });

  it("says what is happening while the action runs", () => {
    expect(slotToggleText(time, false, true).text).toBe("Blocking…");
    expect(slotToggleText(time, true, true).text).toBe("Opening…");
  });

  it("no longer uses the old name, whose visible text 'Make available' was split by the time", () => {
    const { name } = slotToggleText(time, true);
    expect(name).not.toMatch(/^Make .+ available again$/);
  });
});
