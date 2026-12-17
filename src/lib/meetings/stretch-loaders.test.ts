// NET-06-5: the two loaders behind the organizer screens. People come from the directory view (never the
// attendees table), slots that are over are left out, and a failed read is never shown as "no limits".
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase } from "@/test/fake-supabase";

let db = fakeSupabase();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));

import { BOOKING_PEOPLE_LIMIT, loadBookingData } from "./booking";
import { loadRequestLimits } from "./limits";

const EVENT = "e0000000-0000-4000-8000-000000000001";

beforeEach(() => {
  db = fakeSupabase();
  vi.useRealTimers();
});

describe("loadBookingData", () => {
  it("lists joined attendees from the directory and only slots that are not over, grouped by day", async () => {
    db.tables.attendee_directory = {
      data: [
        { id: "c1", name: "Sample Attendee 01", company: "Sample Retail Corp", group_id: "g1" },
        { id: "c2", name: "Sample Attendee 02", company: null, group_id: null },
      ],
      error: null,
    };
    db.tables.attendee_groups = { data: [{ id: "g1", name: "Buyer" }], error: null };
    db.tables.slots = {
      data: [
        { id: "past", starts_at: "2000-01-01T01:00:00Z", ends_at: "2000-01-01T01:15:00Z" },
        { id: "next", starts_at: "2999-12-10T01:00:00Z", ends_at: "2999-12-10T01:15:00Z" },
      ],
      error: null,
    };
    const data = await loadBookingData(EVENT, "Asia/Manila");
    expect(data.people).toEqual([
      { id: "c1", name: "Sample Attendee 01", company: "Sample Retail Corp", groupName: "Buyer" },
      { id: "c2", name: "Sample Attendee 02", company: null, groupName: null },
    ]);
    expect(data.peopleTruncated).toBe(false);
    expect(data.days.flatMap((day) => day.slots.map((slot) => slot.id))).toEqual(["next"]);
    expect(db.calls.map((c) => c.table).sort()).toEqual(["attendee_directory", "attendee_groups", "slots"]);
    expect(db.calls.map((c) => c.table)).not.toContain("attendees");
  });

  it("cuts the people list at the limit and says so", async () => {
    db.tables.attendee_directory = {
      data: Array.from({ length: BOOKING_PEOPLE_LIMIT + 1 }, (_, i) => ({ id: `c${i}`, name: `Sample Attendee ${i}`, company: null, group_id: null })),
      error: null,
    };
    db.tables.attendee_groups = { data: [], error: null };
    db.tables.slots = { data: [], error: null };
    const data = await loadBookingData(EVENT, "Asia/Manila");
    expect(data.people).toHaveLength(BOOKING_PEOPLE_LIMIT);
    expect(data.peopleTruncated).toBe(true);
  });

  it("throws a fixed message when a read fails", async () => {
    db.tables.slots = { data: null, error: { code: "XX000", message: "connection to db.internal failed" } };
    await expect(loadBookingData(EVENT, "Asia/Manila")).rejects.toThrow("Could not load the people and time slots.");
  });
});

describe("loadRequestLimits", () => {
  it("reads the row, or treats no row as no limit", async () => {
    db.tables.request_limits = { data: { max_requests_per_day: 5, max_pending_requests: null }, error: null };
    expect(await loadRequestLimits(EVENT)).toEqual({ maxRequestsPerDay: 5, maxPendingRequests: null });
    db.tables.request_limits = { data: null, error: null };
    expect(await loadRequestLimits(EVENT)).toEqual({ maxRequestsPerDay: null, maxPendingRequests: null });
  });

  it("returns null when the read fails, so the page shows an error instead of 'no limits'", async () => {
    db.tables.request_limits = { data: null, error: { code: "XX000", message: "boom" } };
    expect(await loadRequestLimits(EVENT)).toBeNull();
  });
});
