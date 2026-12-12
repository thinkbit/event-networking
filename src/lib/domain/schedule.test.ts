import { describe, expect, it } from "vitest";

import {
  checkWindowTimes,
  createLocationInput,
  eventDays,
  findOverlappingWindow,
  firstIssue,
  fittingSlotLengths,
  formatDayLabel,
  isLocationNameTaken,
  isWindowLocked,
  locationErrorMessage,
  meetingWindowInput,
  minutesOfDay,
  nextLocationSortOrder,
  previewWindowSlots,
  SCHEDULE_ERRORS,
  timeOfDay,
  windowErrorMessage,
  windowRange,
} from "./schedule";
import { NETWORKING_ERRORS } from "./errors";
import { findConflicts, formatSlotLabel, type TimeRange } from "./slots";

const EVENT_ID = "e0000000-0000-4000-8000-000000000001";
const WINDOW_ID = "90000000-0000-4000-8000-000000000001";
const labels = (slots: TimeRange[], tz?: string) => slots.map((s) => formatSlotLabel(s, tz));

describe("checkWindowTimes", () => {
  it("accepts a window that is a whole number of 10-60 minute slots", () => {
    expect(checkWindowTimes("09:00", "12:00", 15)).toBeNull();
    expect(checkWindowTimes("13:00", "15:00", 20)).toBeNull();
    expect(checkWindowTimes("09:00", "09:10", 10)).toBeNull();
    expect(checkWindowTimes("09:00", "10:00", 60)).toBeNull();
  });

  it("rejects a window that ends before (or when) it starts", () => {
    expect(checkWindowTimes("12:00", "09:00", 15)).toBe("end_before_start");
    expect(checkWindowTimes("09:00", "09:00", 15)).toBe("end_before_start");
  });

  it("rejects slot lengths outside 10-60 minutes or not whole minutes", () => {
    expect(checkWindowTimes("09:00", "10:00", 5)).toBe("slot_out_of_range");
    expect(checkWindowTimes("09:00", "11:00", 90)).toBe("slot_out_of_range");
    expect(checkWindowTimes("09:00", "10:00", 12.5)).toBe("slot_out_of_range");
  });

  it("rejects a slot length that does not fit the window", () => {
    expect(checkWindowTimes("09:00", "10:00", 25)).toBe("slot_does_not_fit");
    expect(checkWindowTimes("09:00", "09:10", 15)).toBe("slot_does_not_fit");
  });

  it("lists the slot lengths that fit", () => {
    expect(fittingSlotLengths("09:00", "10:00")).toEqual([10, 12, 15, 20, 30, 60]);
    expect(fittingSlotLengths("10:00", "09:00")).toEqual([]);
  });

  it("parses and formats times of day", () => {
    expect(minutesOfDay("09:30")).toBe(570);
    expect(timeOfDay(570)).toBe("09:30");
    expect(() => minutesOfDay("24:00")).toThrow(RangeError);
  });
});

describe("previewWindowSlots (same algorithm as generate_slots)", () => {
  it("shows the seed window: Dec 10 09:00-12:00 in 15-minute slots, Manila time", () => {
    const slots = previewWindowSlots({ day: "2026-12-10", startTime: "09:00", endTime: "12:00", slotMinutes: 15 }, "Asia/Manila");
    expect(slots).toHaveLength(12);
    expect(labels(slots, "Asia/Manila")[0]).toBe("09:00–09:15");
    expect(labels(slots, "Asia/Manila").at(-1)).toBe("11:45–12:00");
    expect(slots[0].startsAt.toISOString()).toBe("2026-12-10T01:00:00.000Z");
    expect(findConflicts(slots)).toEqual([]);
  });

  it("uses the event time zone", () => {
    const slots = previewWindowSlots({ day: "2026-12-10", startTime: "09:00", endTime: "10:00", slotMinutes: 30 }, "Asia/Tokyo");
    expect(slots[0].startsAt.toISOString()).toBe("2026-12-10T00:00:00.000Z");
    expect(labels(slots, "Asia/Tokyo")).toEqual(["09:00–09:30", "09:30–10:00"]);
    // The same instants shown in Manila are one hour earlier.
    expect(labels(slots, "Asia/Manila")).toEqual(["08:00–08:30", "08:30–09:00"]);
  });

  it("returns nothing for an invalid draft", () => {
    expect(previewWindowSlots({ day: "2026-12-10", startTime: "10:00", endTime: "09:00", slotMinutes: 15 })).toEqual([]);
    expect(previewWindowSlots({ day: "2026-12-10", startTime: "09:00", endTime: "10:00", slotMinutes: 25 })).toEqual([]);
    expect(previewWindowSlots({ day: "", startTime: "09:00", endTime: "10:00", slotMinutes: 15 })).toEqual([]);
  });
});

describe("findOverlappingWindow / isWindowLocked", () => {
  const existing = [
    { id: "a", ...windowRange({ day: "2026-12-10", startTime: "09:00", endTime: "12:00", slotMinutes: 15 }) },
    { id: "b", ...windowRange({ day: "2026-12-11", startTime: "13:00", endTime: "15:00", slotMinutes: 20 }) },
  ];
  const draft = (day: string, startTime: string, endTime: string) => windowRange({ day, startTime, endTime, slotMinutes: 15 });

  it("finds an overlapping window", () => {
    expect(findOverlappingWindow(draft("2026-12-10", "11:00", "13:00"), existing)?.id).toBe("a");
    expect(findOverlappingWindow(draft("2026-12-11", "08:00", "14:00"), existing)?.id).toBe("b");
  });

  it("allows windows that only touch, or are on another day", () => {
    expect(findOverlappingWindow(draft("2026-12-10", "12:00", "13:00"), existing)).toBeNull();
    expect(findOverlappingWindow(draft("2026-12-11", "09:00", "12:00"), existing)).toBeNull();
  });

  it("ignores the window being edited", () => {
    expect(findOverlappingWindow(draft("2026-12-10", "09:00", "11:00"), existing, "a")).toBeNull();
  });

  it("locks a window when any of its slots has a meeting or request", () => {
    expect(isWindowLocked(["s1", "s2"], new Set(["s2"]))).toBe(true);
    expect(isWindowLocked(["s1", "s2"], new Set(["s9"]))).toBe(false);
    expect(isWindowLocked([], new Set(["s9"]))).toBe(false);
  });
});

describe("eventDays", () => {
  it("lists every day of the event", () => {
    expect(eventDays("2026-12-10", "2026-12-11")).toEqual(["2026-12-10", "2026-12-11"]);
    expect(eventDays("2026-12-31", "2027-01-01")).toEqual(["2026-12-31", "2027-01-01"]);
    expect(eventDays("2026-12-10", "2026-12-10")).toEqual(["2026-12-10"]);
    expect(eventDays("2026-12-11", "2026-12-10")).toEqual([]);
  });

  it("labels a day without shifting it", () => {
    expect(formatDayLabel("2026-12-10")).toBe("Thu, Dec 10");
  });
});

describe("meetingWindowInput", () => {
  const valid = { eventId: EVENT_ID, day: "2026-12-10", startTime: "09:00", endTime: "12:00", slotMinutes: "15" };

  it("accepts a valid window and coerces the slot length", () => {
    const parsed = meetingWindowInput.parse(valid);
    expect(parsed.slotMinutes).toBe(15);
    expect(meetingWindowInput.safeParse({ ...valid, windowId: WINDOW_ID }).success).toBe(true);
  });

  it("rejects bad times, slot lengths and ids with a clear message", () => {
    const check = (patch: Record<string, unknown>) => {
      const result = meetingWindowInput.safeParse({ ...valid, ...patch });
      expect(result.success).toBe(false);
      return result.success ? "" : firstIssue(result.error);
    };
    expect(check({ endTime: "08:00" })).toMatch(/end after it starts/);
    expect(check({ slotMinutes: 5 })).toMatch(/10 to 60/);
    expect(check({ slotMinutes: 70 })).toMatch(/10 to 60/);
    expect(check({ slotMinutes: 25 })).toMatch(/does not fit/);
    expect(check({ startTime: "9am" })).toMatch(/start time/);
    expect(check({ day: "10/12/2026" })).toMatch(/day/);
    expect(check({ eventId: "not-a-uuid" })).toMatch(/event/);
  });
});

describe("locations", () => {
  it("validates names", () => {
    expect(createLocationInput.parse({ eventId: EVENT_ID, name: "  Table 1  " }).name).toBe("Table 1");
    expect(createLocationInput.safeParse({ eventId: EVENT_ID, name: "   " }).success).toBe(false);
    expect(createLocationInput.safeParse({ eventId: EVENT_ID, name: "x".repeat(101) }).success).toBe(false);
  });

  it("detects duplicate names case-insensitively", () => {
    const existing = [{ id: "1", name: "Table 1" }];
    expect(isLocationNameTaken(" table 1 ", existing)).toBe(true);
    expect(isLocationNameTaken("Table 1", existing, "1")).toBe(false);
    expect(isLocationNameTaken("Room A", existing)).toBe(false);
  });

  it("appends new locations at the end", () => {
    expect(nextLocationSortOrder([])).toBe(1);
    expect(nextLocationSortOrder([{ sort_order: 5 }, { sort_order: 2 }])).toBe(6);
  });
});

describe("schedule error messages", () => {
  it("explains window errors", () => {
    expect(windowErrorMessage({ code: "NW004" })).toBe(SCHEDULE_ERRORS.windowLocked);
    expect(windowErrorMessage({ code: "NW008" })).toBe(SCHEDULE_ERRORS.windowOverlap);
    expect(windowErrorMessage({ code: "23P01" })).toBe(SCHEDULE_ERRORS.windowOverlap);
    expect(windowErrorMessage({ code: "23514" })).toBe(SCHEDULE_ERRORS.windowInvalid);
    expect(windowErrorMessage({ code: "NW003" })).toBe(NETWORKING_ERRORS.NW003);
  });

  it("explains location errors", () => {
    expect(locationErrorMessage({ code: "23505" })).toBe(SCHEDULE_ERRORS.locationTaken);
    expect(locationErrorMessage({ code: "23503" })).toBe(SCHEDULE_ERRORS.locationInUse);
    expect(locationErrorMessage({ code: "42501" })).toBe(NETWORKING_ERRORS.NW003);
  });
});
