// NET-06-5: booking a meeting for two attendees. The session is checked first, bad input never reaches
// the database, every business error has a fixed organizer-facing message, and a booking that went
// through is never reported as failed just because the confirmation text could not be built.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase } from "@/test/fake-supabase";

let db = fakeSupabase();
const revalidatePath = vi.fn();
let signedIn = true;

vi.mock("@/lib/auth/session", () => ({
  requireOrganizer: async () => {
    if (!signedIn) throw new Error("REDIRECT:/login");
    return { id: "b0000000-0000-4000-8000-000000000001" };
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));

import { bookMeeting } from "./actions";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const A = "c0000000-0000-4000-8000-000000000001";
const B = "c0000000-0000-4000-8000-000000000002";
const SLOT = "10000000-0000-4000-8000-000000000001";
const MEETING = "20000000-0000-4000-8000-000000000001";
const input = (overrides: Partial<{ eventId: string; attendeeA: string; attendeeB: string; slotId: string }> = {}) => ({
  eventId: EVENT,
  attendeeA: A,
  attendeeB: B,
  slotId: SLOT,
  ...overrides,
});

function confirmationData() {
  db.tables.meetings = { data: { slot_id: SLOT, location_id: "91000000-0000-4000-8000-000000000001" }, error: null };
  db.tables.slots = { data: { starts_at: "2026-12-10T01:00:00Z", ends_at: "2026-12-10T01:15:00Z" }, error: null };
  db.tables.locations = { data: { name: "Table 1" }, error: null };
  db.tables.attendee_directory = {
    data: [
      { id: A, name: "Sample Attendee 01" },
      { id: B, name: "Sample Attendee 02" },
    ],
    error: null,
  };
  db.tables.events = { data: { time_zone: "Asia/Manila" }, error: null };
}

beforeEach(() => {
  db = fakeSupabase();
  signedIn = true;
  revalidatePath.mockClear();
  db.rpc.mockResolvedValue({ data: MEETING, error: null });
  confirmationData();
});

describe("bookMeeting", () => {
  it("needs a signed-in organizer and touches nothing without one", async () => {
    signedIn = false;
    await expect(bookMeeting(input())).rejects.toThrow("REDIRECT:/login");
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.calls).toHaveLength(0);
  });

  it("books through organizer_book_meeting and names who, when and where", async () => {
    const result = await bookMeeting(input());
    expect(db.rpc).toHaveBeenCalledWith("organizer_book_meeting", { p_attendee_a: A, p_attendee_b: B, p_slot: SLOT });
    expect(result).toEqual({
      ok: true,
      message: "Booked Sample Attendee 01 and Sample Attendee 02 on Thu 10 Dec, 9:00–9:15 AM at Table 1. Both will see it in their agenda.",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/organize/meetings");
    expect(revalidatePath).toHaveBeenCalledWith("/agenda");
  });

  it("writes only through the RPC (no direct insert into meetings or the outbox)", async () => {
    await bookMeeting(input());
    expect(db.writes()).toHaveLength(0);
  });

  it("still reports success when the confirmation text cannot be built", async () => {
    db.tables.meetings = { data: null, error: { code: "XX000", message: "boom" } };
    expect(await bookMeeting(input())).toEqual({ ok: true, message: "Meeting booked. Both attendees will see it in their agenda." });
  });

  it.each([
    ["not a uuid", { attendeeA: "x" }],
    ["the same person twice", { attendeeB: A }],
    ["no slot", { slotId: "" }],
    ["a bad event id", { eventId: "1 or 1=1" }],
  ])("refuses %s before the database", async (_name, overrides) => {
    const result = await bookMeeting(input(overrides));
    expect(result.ok).toBe(false);
    expect(db.rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([
    ["NW001", /one of them already has a meeting/i],
    ["NW002", /tables are taken/i],
    ["NW003", /both people must have joined/i],
    ["NW006", /event is not open/i],
  ])("shows a fixed message for %s", async (code, pattern) => {
    db.rpc.mockResolvedValue({ data: null, error: { code, message: "secret table name networking.meetings" } });
    const result = await bookMeeting(input());
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(pattern);
    expect(result.message).not.toContain("networking");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("shows a fixed message for any other error", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "connection to db.internal failed" } });
    expect(await bookMeeting(input())).toEqual({ ok: false, message: "Something went wrong. Please try again." });
  });
});
