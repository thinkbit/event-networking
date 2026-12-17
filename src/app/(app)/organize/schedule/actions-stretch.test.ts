import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * NET-05-5: breaks sent with a window and locations reserved for an attendee group. Same mocks as
 * actions.test.ts; the database rules are in supabase/tests/slots_locations_stretch.test.sql.
 */

const requireOrganizer = vi.fn();
const revalidatePath = vi.fn();

type Result = { data?: unknown; error: { code: string; message?: string } | null };
type Call = { table: string; method: string; args: unknown[] };
const calls: Call[] = [];
const rpcCalls: Array<{ name: string; args: unknown }> = [];
const results: Record<string, Result> = {};

// A stand-in for the query builder: records every call; the awaited result is queued per
// "<table>.<first write method or select>".
function builder(table: string) {
  let op = "select";
  const chain: Record<string, unknown> = {};
  for (const method of ["select", "eq", "insert", "update", "delete"]) {
    chain[method] = (...args: unknown[]) => {
      calls.push({ table, method, args });
      if (method === "insert" || method === "update" || method === "delete") op = method;
      return chain;
    };
  }
  chain.then = (resolve: (value: Result) => unknown) =>
    Promise.resolve(results[`${table}.${op}`] ?? { data: [{ id: "x" }], error: null }).then(resolve);
  return chain;
}

vi.mock("@/lib/auth/session", () => ({ requireOrganizer: () => requireOrganizer() }));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => revalidatePath(path) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => builder(table),
    rpc: (name: string, args: unknown) => {
      rpcCalls.push({ name, args });
      return Promise.resolve(results[`rpc.${name}`] ?? { data: "w", error: null });
    },
  }),
}));

import { createLocation, saveWindow, setLocationReservation } from "./actions";
import { NETWORKING_ERRORS } from "@/lib/domain/errors";
import { BREAK_ISSUE_MESSAGES, SCHEDULE_ERRORS } from "@/lib/domain/schedule";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const WINDOW = "90000000-0000-4000-8000-000000000002";
const LOCATION = "91000000-0000-4000-8000-000000000005";
const SPONSOR = "f0000000-0000-4000-8000-000000000003";
const NOT_ALLOWED = NETWORKING_ERRORS.NW003;
const RAW = 'insert or update on table "locations" violates foreign key constraint "locations_reserved_group_fk"';

const window = (patch: Record<string, unknown> = {}) =>
  saveWindow({ eventId: EVENT, day: "2026-12-11", startTime: "09:00", endTime: "12:00", slotMinutes: "15", ...patch } as Parameters<typeof saveWindow>[0]);

const dbCalls = () => calls.length + rpcCalls.length;

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  rpcCalls.length = 0;
  for (const key of Object.keys(results)) delete results[key];
  requireOrganizer.mockResolvedValue({ id: "user-1", isOrganizer: true });
});

describe("saveWindow with breaks", () => {
  it("sends the breaks as local times and counts the slots around them", async () => {
    const result = await window({ breaks: [{ start: "10:30", end: "10:45", extra: "smuggled" }] });
    expect(result).toEqual({ ok: true, message: "Window added: 11 slots and 1 break." });
    expect(rpcCalls[0].args).toEqual({
      p_event_id: EVENT,
      p_window_id: null,
      p_day: "2026-12-11",
      p_start_time: "09:00",
      p_end_time: "12:00",
      p_slot_minutes: 15,
      p_breaks: [{ start: "10:30", end: "10:45" }],
    });
  });

  it("sends an empty list when the last break is removed (so the database clears them)", async () => {
    expect(await window({ windowId: WINDOW, breaks: [] })).toEqual({ ok: true, message: "Window updated: 12 slots." });
    expect((rpcCalls[0].args as { p_breaks: unknown }).p_breaks).toEqual([]);
  });

  it.each([
    ["a break outside the window", [{ start: "08:30", end: "09:15" }], BREAK_ISSUE_MESSAGES.break_outside_window],
    ["a break that ends before it starts", [{ start: "11:00", end: "10:45" }], BREAK_ISSUE_MESSAGES.break_end_before_start],
    ["overlapping breaks", [{ start: "10:00", end: "10:30" }, { start: "10:15", end: "10:45" }], BREAK_ISSUE_MESSAGES.break_overlap],
    ["a break time that is not HH:mm", [{ start: "10am", end: "10:45" }], BREAK_ISSUE_MESSAGES.break_incomplete],
    ["breaks that leave no slot", [{ start: "09:00", end: "12:00" }], SCHEDULE_ERRORS.breaksLeaveNoSlot],
    [
      "more than 20 breaks",
      Array.from({ length: 21 }, (_, i) => ({ start: `09:${String(i).padStart(2, "0")}`, end: `09:${String(i + 1).padStart(2, "0")}` })),
      BREAK_ISSUE_MESSAGES.too_many_breaks,
    ],
  ])("refuses %s before the database is called", async (_name, breaks, message) => {
    expect(await window({ breaks })).toEqual({ ok: false, message });
    expect(dbCalls()).toBe(0);
  });

  it("explains a locked window (NW004) without the raw message", async () => {
    results["rpc.save_meeting_window"] = { error: { code: "NW004", message: RAW } };
    expect(await window({ windowId: WINDOW, breaks: [{ start: "10:30", end: "10:45" }] })).toEqual({
      ok: false,
      message: SCHEDULE_ERRORS.windowLocked,
    });
  });
});

describe("setLocationReservation", () => {
  it("checks the organizer role first", async () => {
    requireOrganizer.mockRejectedValue(new Error("NEXT_REDIRECT /forbidden"));
    await expect(setLocationReservation({ id: LOCATION, groupId: SPONSOR })).rejects.toThrow("NEXT_REDIRECT");
    expect(dbCalls()).toBe(0);
  });

  it("updates only reserved_group_id", async () => {
    expect((await setLocationReservation({ id: LOCATION, groupId: SPONSOR })).ok).toBe(true);
    expect(calls).toContainEqual({ table: "locations", method: "update", args: [{ reserved_group_id: SPONSOR }] });
    expect(calls).toContainEqual({ table: "locations", method: "eq", args: ["id", LOCATION] });
    expect(revalidatePath).toHaveBeenCalledWith("/organize/schedule");
  });

  it("removes a reservation with null", async () => {
    const result = await setLocationReservation({ id: LOCATION, groupId: null });
    expect(result).toEqual({ ok: true, message: "Reservation removed: any meeting can be assigned to this location." });
    expect(calls).toContainEqual({ table: "locations", method: "update", args: [{ reserved_group_id: null }] });
  });

  it.each([
    ["a location id that is not a uuid", { id: "nope", groupId: SPONSOR }],
    ["a group id that is not a uuid", { id: LOCATION, groupId: "' or 1=1 --" }],
    ["a missing group id", { id: LOCATION }],
  ])("refuses %s without calling the database", async (_name, input) => {
    expect(await setLocationReservation(input as Parameters<typeof setLocationReservation>[0])).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(dbCalls()).toBe(0);
  });

  it("answers 'not allowed' when RLS hides the location", async () => {
    results["locations.update"] = { data: [], error: null };
    expect(await setLocationReservation({ id: LOCATION, groupId: SPONSOR })).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("explains a group of another event (23503) without the raw message", async () => {
    results["locations.update"] = { error: { code: "23503", message: RAW } };
    expect(await setLocationReservation({ id: LOCATION, groupId: SPONSOR })).toEqual({ ok: false, message: SCHEDULE_ERRORS.groupNotFound });
  });
});

describe("createLocation with a reservation", () => {
  beforeEach(() => {
    results["locations.select"] = { data: [], error: null };
    results["locations.insert"] = { error: null };
  });

  it("inserts the reserved group with the new location", async () => {
    expect((await createLocation({ eventId: EVENT, name: "Sponsor Booth B", reservedGroupId: SPONSOR })).ok).toBe(true);
    expect(calls).toContainEqual({
      table: "locations",
      method: "insert",
      args: [{ event_id: EVENT, name: "Sponsor Booth B", sort_order: 1, reserved_group_id: SPONSOR }],
    });
  });

  it("refuses a group id that is not a uuid", async () => {
    expect((await createLocation({ eventId: EVENT, name: "Booth", reservedGroupId: "x" })).ok).toBe(false);
    expect(dbCalls()).toBe(0);
  });

  it("explains a group that no longer exists", async () => {
    results["locations.insert"] = { error: { code: "23503", message: RAW } };
    expect(await createLocation({ eventId: EVENT, name: "Booth", reservedGroupId: SPONSOR })).toEqual({
      ok: false,
      message: SCHEDULE_ERRORS.groupNotFound,
    });
  });
});
