// NET-01-3: failed joins are counted per user (record_join_failure) and NW012 blocks further
// attempts. Every failure gives a fixed message, so a wrong code never reveals that an event exists.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NETWORKING_ERRORS } from "@/lib/domain/errors";
import { fakeSupabase } from "@/test/fake-supabase";

let db = fakeSupabase();

vi.mock("@/lib/auth/session", () => ({ requireUser: async () => ({ id: "b0000000-0000-4000-8000-000000000021" }) }));
vi.mock("@/lib/attendee/attendance", () => ({ loadMyAttendances: async () => [] }));
vi.mock("@/lib/attendee/event-cookie", () => ({ setActiveEventCookie: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

import { joinEvent } from "./event-actions";

const form = (code: string) => {
  const data = new FormData();
  data.set("code", code);
  return data;
};
const joinFails = (code: string, message = "") =>
  db.rpc.mockImplementation(async (name: unknown) =>
    name === "join_event" ? { data: null, error: { code, message } } : { data: null, error: null },
  );

beforeEach(() => {
  db = fakeSupabase();
});

describe("joinEvent rate limit", () => {
  it.each(["NW005", "NW006", "NW007"])("records a failed join (%s)", async (code) => {
    joinFails(code);
    const state = await joinEvent({}, form("ABCD2345"));
    expect(state.error).toBe(NETWORKING_ERRORS[code as "NW005"]);
    expect(db.rpc.mock.calls.map((c) => c[0])).toEqual(["join_event", "record_join_failure"]);
  });

  it("shows the NW012 message and does not record more failures once blocked", async () => {
    joinFails("NW012");
    const state = await joinEvent({}, form("ABCD2345"));
    expect(state.error).toBe(NETWORKING_ERRORS.NW012);
    expect(db.rpc.mock.calls.map((c) => c[0])).toEqual(["join_event"]);
  });

  it("does not record a success", async () => {
    db.rpc.mockResolvedValue({ data: "c0000000-0000-4000-8000-000000000001", error: null });
    db.tables.attendees = { data: { event_id: "e0000000-0000-4000-8000-000000000001" }, error: null };
    await expect(joinEvent({}, form("EXPO2026"))).rejects.toThrow("REDIRECT:/profile?joined=new");
    expect(db.rpc.mock.calls.map((c) => c[0])).toEqual(["join_event"]);
  });

  it("sends a new attendee to the onboarding questions when the event has some (NET-03-5)", async () => {
    db.rpc.mockResolvedValue({ data: "c0000000-0000-4000-8000-000000000001", error: null });
    db.tables.attendees = { data: { event_id: "e0000000-0000-4000-8000-000000000001" }, error: null };
    db.tables.onboarding_options = { data: [{ id: "a6000000-0000-4000-8000-000000000001" }], error: null };
    await expect(joinEvent({}, form("EXPO2026"))).rejects.toThrow("REDIRECT:/onboarding?joined=new");
    expect(db.writes()).toEqual([]);
  });

  it("gives an unknown code and an existing code in another org the same answer", async () => {
    joinFails("NW005", "no event with code SUMMIT27");
    const state = await joinEvent({}, form("SUMMIT27"));
    expect(state.error).toBe(NETWORKING_ERRORS.NW005);
    expect(state.error).not.toContain("SUMMIT27");
  });

  it("never shows database text", async () => {
    joinFails("XX000", 'function networking.join_event(text) failed at "attendees_pkey"');
    expect((await joinEvent({}, form("ABCD2345"))).error).toBe("Something went wrong. Please try again.");
  });
});
