import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { checkWindowTimes, eventDays, previewWindowSlots, windowRange, type WindowDraft } from "./schedule";
import {
  findConflicts,
  formatSlotLabel,
  generateSlots,
  localDay,
  MAX_BREAKS_PER_WINDOW,
  MAX_SLOTS_PER_WINDOW,
  zonedTimeToUtc,
  type TimeRange,
} from "./slots";

/**
 * NET-05-3: slot generation across several windows, event days and time zones, slot lengths that do
 * not divide the window evenly, and the 500-slot cap. generateSlots() mirrors networking.generate_slots();
 * the organizer screen (previewWindowSlots / checkWindowTimes) and the database refuse uneven windows.
 */

const labels = (slots: TimeRange[], tz?: string) => slots.map((s) => formatSlotLabel(s, tz));
const MANILA = "Asia/Manila";

describe("an event with several windows over several days", () => {
  // The seed event: Dec 10-11 2026 in Manila, with a break in the first window.
  const days = eventDays("2026-12-10", "2026-12-11");
  const windows: Array<WindowDraft & { breaks?: { startAt: Date; endAt: Date }[] }> = [
    {
      day: "2026-12-10",
      startTime: "09:00",
      endTime: "12:00",
      slotMinutes: 15,
      breaks: [{ startAt: zonedTimeToUtc("2026-12-10", "10:30"), endAt: zonedTimeToUtc("2026-12-10", "10:45") }],
    },
    { day: "2026-12-10", startTime: "13:00", endTime: "15:00", slotMinutes: 20 },
    { day: "2026-12-11", startTime: "07:00", endTime: "08:00", slotMinutes: 30 },
    { day: "2026-12-11", startTime: "13:00", endTime: "15:00", slotMinutes: 20 },
  ];
  const generated = windows.map((w) => {
    const range = windowRange(w, MANILA);
    return { window: w, range, slots: generateSlots({ startAt: range.startsAt, endAt: range.endsAt, slotMinutes: w.slotMinutes, breaks: w.breaks }) };
  });
  const all = generated.flatMap((g) => g.slots);

  it("generates each window's slots (the break removes one slot of the first window)", () => {
    expect(generated.map((g) => g.slots.length)).toEqual([11, 6, 2, 6]);
    expect(all).toHaveLength(25);
  });

  it("never lets slots of different windows overlap", () => {
    expect(findConflicts(all)).toEqual([]);
  });

  it("keeps every slot inside its own window", () => {
    for (const { range, slots } of generated) {
      for (const slot of slots) {
        expect(slot.startsAt.getTime()).toBeGreaterThanOrEqual(range.startsAt.getTime());
        expect(slot.endsAt.getTime()).toBeLessThanOrEqual(range.endsAt.getTime());
      }
    }
  });

  it("puts every slot on its window's event day in the event time zone, even before 08:00 (previous UTC day)", () => {
    for (const { window, slots } of generated) {
      for (const slot of slots) expect(localDay(slot.startsAt, MANILA)).toBe(window.day);
    }
    const early = generated[2].slots;
    expect(early[0].startsAt.toISOString()).toBe("2026-12-10T23:00:00.000Z");
    expect(labels(early, MANILA)).toEqual(["07:00–07:30", "07:30–08:00"]);
    expect(new Set(all.map((s) => localDay(s.startsAt, MANILA)))).toEqual(new Set(days));
  });

  it("previews the same slots on the organizer screen (no breaks there)", () => {
    for (const { window, slots } of generated.slice(1)) {
      expect(previewWindowSlots(window, MANILA)).toEqual(slots);
    }
  });
});

describe("event days in a time zone with a DST change", () => {
  // New York leaves daylight saving time on Sunday 1 Nov 2026 at 02:00.
  const tz = "America/New_York";
  const days = eventDays("2026-10-31", "2026-11-01");

  it("keeps the local times of each day while the UTC offset changes", () => {
    const perDay = days.map((day) => previewWindowSlots({ day, startTime: "09:00", endTime: "10:00", slotMinutes: 15 }, tz));
    expect(perDay[0][0].startsAt.toISOString()).toBe("2026-10-31T13:00:00.000Z"); // EDT, UTC-4
    expect(perDay[1][0].startsAt.toISOString()).toBe("2026-11-01T14:00:00.000Z"); // EST, UTC-5
    for (const [i, slots] of perDay.entries()) {
      expect(labels(slots, tz)).toEqual(["09:00–09:15", "09:15–09:30", "09:30–09:45", "09:45–10:00"]);
      for (const slot of slots) expect(localDay(slot.startsAt, tz)).toBe(days[i]);
    }
  });

  it("generates a window across the change in real minutes (01:00-03:00 local is three hours)", () => {
    const slots = generateSlots({
      startAt: zonedTimeToUtc("2026-11-01", "01:00", tz),
      endAt: zonedTimeToUtc("2026-11-01", "03:00", tz),
      slotMinutes: 60,
    });
    expect(slots).toHaveLength(3);
    expect(findConflicts(slots)).toEqual([]);
  });
});

describe("slot lengths that do not divide the window evenly", () => {
  const day = "2026-12-10";
  const at = (time: string) => zonedTimeToUtc(day, time);
  const slotsOf = (start: string, end: string, slotMinutes: number) => generateSlots({ startAt: at(start), endAt: at(end), slotMinutes });

  it.each([
    ["09:00", "10:00", 25, ["09:00–09:25", "09:25–09:50"]],
    ["09:00", "11:00", 45, ["09:00–09:45", "09:45–10:30"]],
    ["09:00", "09:30", 7, ["09:00–09:07", "09:07–09:14", "09:14–09:21", "09:21–09:28"]],
    ["09:00", "10:00", 40, ["09:00–09:40"]],
    ["09:00", "10:00", 90, []],
  ])("%s-%s in %i-minute slots drops the tail shorter than one slot", (start, end, minutes, expected) => {
    expect(labels(slotsOf(start, end, minutes))).toEqual(expected);
  });

  it("always makes floor(length / slot) back-to-back slots and never runs past the window", () => {
    for (const length of [10, 25, 59, 60, 61, 95, 180, 241]) {
      for (const minutes of [5, 7, 10, 12, 15, 25, 30, 45, 60, 240]) {
        const start = at("08:00");
        const end = new Date(start.getTime() + length * 60_000);
        const slots = generateSlots({ startAt: start, endAt: end, slotMinutes: minutes });
        expect(slots).toHaveLength(Math.floor(length / minutes));
        slots.forEach((slot, i) => {
          expect(slot.startsAt.getTime()).toBe(start.getTime() + i * minutes * 60_000);
          expect(slot.endsAt.getTime() - slot.startsAt.getTime()).toBe(minutes * 60_000);
        });
        const lastEnd = slots.at(-1)?.endsAt.getTime() ?? start.getTime();
        expect(end.getTime() - lastEnd).toBeLessThan(minutes * 60_000);
      }
    }
  });

  it("drops a slot cut short by a break at the end of the window", () => {
    const slots = generateSlots({ startAt: at("09:00"), endAt: at("10:00"), slotMinutes: 20, breaks: [{ startAt: at("09:50"), endAt: at("10:00") }] });
    expect(labels(slots)).toEqual(["09:00–09:20", "09:20–09:40"]);
  });

  it("is refused on the organizer screen (and by the database), so no window has an unusable tail", () => {
    for (let minutes = 10; minutes <= 60; minutes++) {
      const draft = { day, startTime: "09:00", endTime: "12:00", slotMinutes: minutes };
      const fits = 180 % minutes === 0;
      expect(checkWindowTimes("09:00", "12:00", minutes)).toBe(fits ? null : "slot_does_not_fit");
      expect(previewWindowSlots(draft, MANILA)).toHaveLength(fits ? 180 / minutes : 0);
    }
  });
});

describe("the slot cap (fix: a crafted window cannot create millions of slots)", () => {
  const start = zonedTimeToUtc("2026-12-11", "16:00");
  const after = (minutes: number) => new Date(start.getTime() + minutes * 60_000);

  it("allows exactly 500 slots", () => {
    expect(MAX_SLOTS_PER_WINDOW).toBe(500);
    expect(generateSlots({ startAt: start, endAt: after(5000), slotMinutes: 10 })).toHaveLength(500);
  });

  it("refuses 501 slots and a 30-day window before building any slot", () => {
    expect(() => generateSlots({ startAt: start, endAt: after(5010), slotMinutes: 10 })).toThrow(/at most 500 slots/);
    expect(() => generateSlots({ startAt: start, endAt: after(30 * 24 * 60), slotMinutes: 10 })).toThrow(RangeError);
    expect(() => generateSlots({ startAt: start, endAt: after(100 * 365 * 24 * 60), slotMinutes: 5 })).toThrow(RangeError);
  });

  it("counts whole slots only (a tail does not push a window over the cap)", () => {
    expect(generateSlots({ startAt: start, endAt: after(5009), slotMinutes: 10 })).toHaveLength(500);
  });

  it("allows at most 20 breaks", () => {
    expect(MAX_BREAKS_PER_WINDOW).toBe(20);
    const breaks = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ startAt: after(i * 20), endAt: after(i * 20 + 5) }));
    expect(generateSlots({ startAt: start, endAt: after(600), slotMinutes: 10, breaks: breaks(20) }).length).toBeGreaterThan(0);
    expect(() => generateSlots({ startAt: start, endAt: after(600), slotMinutes: 10, breaks: breaks(21) })).toThrow(/at most 20 breaks/);
  });

  it("uses the same limits as the database migration", () => {
    const dir = path.join(process.cwd(), "supabase/migrations");
    const file = readdirSync(dir).find((name) => name.endsWith("_slots_locations_security.sql"));
    expect(file, "migration *_slots_locations_security.sql").toBeDefined();
    const sql = readFileSync(path.join(dir, file as string), "utf8");
    expect(sql).toContain(`make_interval(mins => ${MAX_SLOTS_PER_WINDOW} * slot_minutes)`);
    expect(sql).toContain(`jsonb_array_length(breaks) <= ${MAX_BREAKS_PER_WINDOW}`);
    expect(sql).toContain(`> ${MAX_SLOTS_PER_WINDOW} then`);
    expect(sql).toContain(`jsonb_array_length(v_window.breaks) > ${MAX_BREAKS_PER_WINDOW} then`);
  });
});
