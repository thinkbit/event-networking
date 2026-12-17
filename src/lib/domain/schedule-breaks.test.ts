import { describe, expect, it } from "vitest";

import {
  checkBreaks,
  countWindowSlots,
  createLocationInput,
  formatBreaks,
  locationReservationInput,
  meetingWindowInput,
  previewWindowSlots,
  SCHEDULE_ERRORS,
  suggestBreak,
  BREAK_ISSUE_MESSAGES,
} from "./schedule";
import { formatSlotLabel, generateSlots, MAX_BREAKS_PER_WINDOW, zonedTimeToUtc } from "./slots";

/** NET-05-5: breaks inside a meeting window and locations reserved for an attendee group. */

const EVENT = "e0000000-0000-4000-8000-000000000001";
const GROUP = "f0000000-0000-4000-8000-000000000003";
const LOCATION = "91000000-0000-4000-8000-000000000005";
const labels = (draft: Parameters<typeof previewWindowSlots>[0], tz = "Asia/Manila") =>
  previewWindowSlots(draft, tz).map((s) => formatSlotLabel(s, tz));

describe("checkBreaks", () => {
  it("accepts breaks inside the window, also touching each other or the window's ends", () => {
    expect(checkBreaks("09:00", "12:00", [])).toBeNull();
    expect(checkBreaks("09:00", "12:00", [{ start: "10:30", end: "10:45" }])).toBeNull();
    expect(checkBreaks("09:00", "12:00", [{ start: "09:00", end: "09:15" }, { start: "11:45", end: "12:00" }])).toBeNull();
    expect(checkBreaks("09:00", "12:00", [{ start: "10:00", end: "10:15" }, { start: "10:15", end: "10:30" }])).toBeNull();
  });

  it("names the break that is wrong", () => {
    expect(checkBreaks("09:00", "12:00", [{ start: "10:30", end: "10:45" }, { start: "", end: "11:00" }])).toEqual({
      issue: "break_incomplete",
      index: 1,
    });
    expect(checkBreaks("09:00", "12:00", [{ start: "10:45", end: "10:30" }])).toEqual({ issue: "break_end_before_start", index: 0 });
    expect(checkBreaks("09:00", "12:00", [{ start: "10:30", end: "10:30" }])).toEqual({ issue: "break_end_before_start", index: 0 });
    expect(checkBreaks("09:00", "12:00", [{ start: "08:45", end: "09:15" }])).toEqual({ issue: "break_outside_window", index: 0 });
    expect(checkBreaks("09:00", "12:00", [{ start: "11:45", end: "12:15" }])).toEqual({ issue: "break_outside_window", index: 0 });
    expect(
      checkBreaks("09:00", "12:00", [
        { start: "10:00", end: "10:30" },
        { start: "11:00", end: "11:15" },
        { start: "10:15", end: "10:45" },
      ]),
    ).toEqual({ issue: "break_overlap", index: 2 });
  });

  it("allows at most 20 breaks (same cap as the database)", () => {
    const many = Array.from({ length: MAX_BREAKS_PER_WINDOW + 1 }, (_, i) => ({
      start: `09:${String(i * 2).padStart(2, "0")}`,
      end: `09:${String(i * 2 + 1).padStart(2, "0")}`,
    }));
    expect(checkBreaks("09:00", "12:00", many.slice(0, MAX_BREAKS_PER_WINDOW))).toBeNull();
    expect(checkBreaks("09:00", "12:00", many)?.issue).toBe("too_many_breaks");
  });

  it("has a message for every issue", () => {
    for (const message of Object.values(BREAK_ISSUE_MESSAGES)) expect(message.length).toBeGreaterThan(10);
  });
});

describe("no slots during breaks", () => {
  it("previews the slots around a 10:30-10:45 break", () => {
    expect(
      labels({ day: "2026-12-10", startTime: "09:00", endTime: "12:00", slotMinutes: 15, breakTimes: [{ start: "10:30", end: "10:45" }] }),
    ).toEqual([
      "09:00–09:15",
      "09:15–09:30",
      "09:30–09:45",
      "09:45–10:00",
      "10:00–10:15",
      "10:15–10:30",
      "10:45–11:00",
      "11:00–11:15",
      "11:15–11:30",
      "11:30–11:45",
      "11:45–12:00",
    ]);
  });

  it("restarts after a break that does not fit the slot grid, and drops the short tail", () => {
    expect(
      labels({ day: "2026-12-11", startTime: "09:00", endTime: "10:00", slotMinutes: 15, breakTimes: [{ start: "09:15", end: "09:25" }] }),
    ).toEqual(["09:00–09:15", "09:25–09:40", "09:40–09:55"]);
  });

  it("previews nothing while a break is invalid", () => {
    expect(labels({ day: "2026-12-11", startTime: "09:00", endTime: "10:00", slotMinutes: 15, breakTimes: [{ start: "08:00", end: "09:15" }] })).toEqual(
      [],
    );
  });

  it("counts the same slots as generateSlots (the mirror of generate_slots)", () => {
    const cases = [
      { start: "09:00", end: "12:00", slot: 15, breaks: [{ start: "10:30", end: "10:45" }] },
      { start: "09:00", end: "12:00", slot: 20, breaks: [{ start: "10:00", end: "10:30" }, { start: "11:30", end: "12:00" }] },
      { start: "13:00", end: "17:00", slot: 30, breaks: [{ start: "15:10", end: "15:20" }] },
      { start: "09:00", end: "10:00", slot: 10, breaks: [] },
      { start: "09:00", end: "10:00", slot: 15, breaks: [{ start: "09:00", end: "10:00" }] },
    ];
    for (const c of cases) {
      const day = "2026-12-11";
      const generated = generateSlots({
        startAt: zonedTimeToUtc(day, c.start),
        endAt: zonedTimeToUtc(day, c.end),
        slotMinutes: c.slot,
        breaks: c.breaks.map((b) => ({ startAt: zonedTimeToUtc(day, b.start), endAt: zonedTimeToUtc(day, b.end) })),
      });
      expect(countWindowSlots(c.start, c.end, c.slot, c.breaks)).toBe(generated.length);
    }
  });

  it("formats breaks for the window list", () => {
    expect(formatBreaks([{ start: "10:30", end: "10:45" }])).toBe("10:30–10:45");
    expect(formatBreaks([{ start: "10:30", end: "10:45" }, { start: "15:00", end: "15:15" }])).toBe("10:30–10:45, 15:00–15:15");
  });
});

describe("suggestBreak", () => {
  it("suggests one slot in the middle of the window, on the slot grid", () => {
    expect(suggestBreak({ startTime: "09:00", endTime: "12:00", slotMinutes: 15, breaks: [] })).toEqual({ start: "10:30", end: "10:45" });
    expect(suggestBreak({ startTime: "13:00", endTime: "15:00", slotMinutes: 20, breaks: [] })).toEqual({ start: "14:00", end: "14:20" });
  });

  it("suggests the next break one slot after the last one, never past the window's end", () => {
    expect(suggestBreak({ startTime: "09:00", endTime: "12:00", slotMinutes: 15, breaks: [{ start: "10:30", end: "10:45" }] })).toEqual({
      start: "11:00",
      end: "11:15",
    });
    expect(suggestBreak({ startTime: "09:00", endTime: "12:00", slotMinutes: 15, breaks: [{ start: "11:30", end: "11:45" }] })).toEqual({
      start: "11:45",
      end: "12:00",
    });
  });

  it("stays usable while the window times are being typed", () => {
    expect(suggestBreak({ startTime: "", endTime: "12:00", slotMinutes: 15, breaks: [] })).toEqual({ start: "", end: "" });
    expect(suggestBreak({ startTime: "09:00", endTime: "12:00", slotMinutes: Number.NaN, breaks: [] })).toEqual({ start: "10:30", end: "10:45" });
  });
});

describe("meetingWindowInput with breaks", () => {
  const base = { eventId: EVENT, day: "2026-12-11", startTime: "09:00", endTime: "12:00", slotMinutes: 15 };

  it("defaults to no breaks and keeps only start and end", () => {
    expect(meetingWindowInput.parse(base).breaks).toEqual([]);
    expect(meetingWindowInput.parse({ ...base, breaks: [{ start: "10:30", end: "10:45", start_at: "x" }] }).breaks).toEqual([
      { start: "10:30", end: "10:45" },
    ]);
  });

  it("points the error at the break", () => {
    const result = meetingWindowInput.safeParse({ ...base, breaks: [{ start: "10:30", end: "10:45" }, { start: "11:00", end: "13:00" }] });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({ path: ["breaks", 1], message: BREAK_ISSUE_MESSAGES.break_outside_window });
  });

  it("refuses breaks that leave no slot", () => {
    const result = meetingWindowInput.safeParse({ ...base, endTime: "09:15", breaks: [{ start: "09:00", end: "09:10" }] });
    expect(result.error?.issues[0]?.message).toBe(SCHEDULE_ERRORS.breaksLeaveNoSlot);
  });

  it("reports the window's own problem before the breaks'", () => {
    const result = meetingWindowInput.safeParse({ ...base, slotMinutes: 25, breaks: [{ start: "13:00", end: "14:00" }] });
    expect(result.error?.issues).toHaveLength(1);
    expect(result.error?.issues[0]?.path).toEqual(["slotMinutes"]);
  });
});

describe("reserved locations", () => {
  it("accepts a group id or null", () => {
    expect(locationReservationInput.parse({ id: LOCATION, groupId: GROUP })).toEqual({ id: LOCATION, groupId: GROUP });
    expect(locationReservationInput.parse({ id: LOCATION, groupId: null })).toEqual({ id: LOCATION, groupId: null });
  });

  it("refuses anything that is not a uuid", () => {
    expect(locationReservationInput.safeParse({ id: LOCATION, groupId: "Sponsor" }).success).toBe(false);
    expect(locationReservationInput.safeParse({ id: "1", groupId: GROUP }).success).toBe(false);
    expect(locationReservationInput.safeParse({ id: LOCATION }).success).toBe(false);
  });

  it("lets a new location be reserved when it is created", () => {
    expect(createLocationInput.parse({ eventId: EVENT, name: "Sponsor Booth B", reservedGroupId: GROUP }).reservedGroupId).toBe(GROUP);
    expect(createLocationInput.parse({ eventId: EVENT, name: "Table 9" }).reservedGroupId).toBeUndefined();
    expect(createLocationInput.safeParse({ eventId: EVENT, name: "Table 9", reservedGroupId: "x" }).success).toBe(false);
  });
});
