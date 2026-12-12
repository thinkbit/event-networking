// NET-06-5: saving the request limits. The session is checked first, bad input never reaches the
// database, staff (who may read but not write) get one "not allowed" answer, and no database text is shown.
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

import { saveRequestLimits } from "./actions";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const input = (overrides: Partial<{ eventId: string; maxRequestsPerDay: string; maxPendingRequests: string }> = {}) => ({
  eventId: EVENT,
  maxRequestsPerDay: "5",
  maxPendingRequests: "3",
  ...overrides,
});

beforeEach(() => {
  db = fakeSupabase();
  signedIn = true;
  revalidatePath.mockClear();
  db.tables.request_limits = { data: [{ event_id: EVENT }], error: null };
});

describe("saveRequestLimits", () => {
  it("needs a signed-in organizer and touches nothing without one", async () => {
    signedIn = false;
    await expect(saveRequestLimits(input())).rejects.toThrow("REDIRECT:/login");
    expect(db.calls).toHaveLength(0);
  });

  it("upserts both limits for the event and refreshes the page", async () => {
    const result = await saveRequestLimits(input());
    expect(result).toEqual({ ok: true, message: "Limits saved. They apply to the next request." });
    const [call] = db.writes();
    expect(call.table).toBe("request_limits");
    expect(call.args[call.chain.indexOf("upsert")]).toEqual([
      { event_id: EVENT, max_requests_per_day: 5, max_pending_requests: 3 },
      { onConflict: "event_id" },
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/organize/meetings/limits");
  });

  it("stores a blank box as no limit and says so when both are blank", async () => {
    const result = await saveRequestLimits(input({ maxRequestsPerDay: "", maxPendingRequests: "" }));
    expect(result).toEqual({ ok: true, message: "Limits removed. Attendees can send as many requests as they like." });
    const [call] = db.writes();
    expect(call.args[call.chain.indexOf("upsert")][0]).toEqual({ event_id: EVENT, max_requests_per_day: null, max_pending_requests: null });
  });

  it.each([
    ["0", "5"],
    ["101", "5"],
    ["2.5", "5"],
    ["abc", "5"],
    ["5", "-1"],
  ])("refuses per day %j / pending %j before the database", async (perDay, pending) => {
    const result = await saveRequestLimits(input({ maxRequestsPerDay: perDay, maxPendingRequests: pending }));
    expect(result.ok).toBe(false);
    expect(db.calls).toHaveLength(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("refuses an event id that is not a uuid", async () => {
    expect((await saveRequestLimits(input({ eventId: "1 or 1=1" }))).ok).toBe(false);
    expect(db.calls).toHaveLength(0);
  });

  it("answers 'not allowed' for staff (RLS refuses) and for a write that touched no row", async () => {
    db.tables.request_limits = { data: null, error: { code: "42501", message: 'new row violates row-level security policy for table "request_limits"' } };
    const refused = await saveRequestLimits(input());
    expect(refused).toEqual({ ok: false, message: "Only owners and admins can change the request limits." });
    expect(JSON.stringify(refused)).not.toContain("row-level");

    db.tables.request_limits = { data: [], error: null };
    expect(await saveRequestLimits(input())).toEqual({ ok: false, message: "Only owners and admins can change the request limits." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("shows a fixed message for other database errors", async () => {
    db.tables.request_limits = { data: null, error: { code: "XX000", message: "connection to server at db.internal failed" } };
    const result = await saveRequestLimits(input());
    expect(result).toEqual({ ok: false, message: "Something went wrong. Please try again." });
  });
});
