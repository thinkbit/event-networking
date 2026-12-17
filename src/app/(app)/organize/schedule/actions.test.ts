import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * NET-05-3: the organizer actions for meeting windows and locations. Each checks the role first,
 * validates its input with zod before the database is called, sends only the parsed fields, and
 * maps database errors to fixed messages (never the raw text). RLS and save_meeting_window() are the
 * real guards; supabase/tests/slots_locations_security.test.sql covers them.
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

import { createLocation, deleteLocation, deleteWindow, renameLocation, saveWindow, setLocationActive } from "./actions";
import { NETWORKING_ERRORS } from "@/lib/domain/errors";
import { SCHEDULE_ERRORS } from "@/lib/domain/schedule";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const WINDOW = "90000000-0000-4000-8000-000000000002";
const LOCATION = "91000000-0000-4000-8000-000000000001";
const NOT_ALLOWED = NETWORKING_ERRORS.NW003;
const GENERIC = "Something went wrong. Please try again.";
const RAW = 'relation "networking.meeting_windows" violates something secret';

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

describe("every schedule action checks the organizer role first", () => {
  it.each([
    ["saveWindow", () => window()],
    ["deleteWindow", () => deleteWindow({ id: WINDOW })],
    ["createLocation", () => createLocation({ eventId: EVENT, name: "Table 9" })],
    ["renameLocation", () => renameLocation({ id: LOCATION, name: "Table 9" })],
    ["setLocationActive", () => setLocationActive({ id: LOCATION, active: false })],
    ["deleteLocation", () => deleteLocation({ id: LOCATION })],
  ])("%s does nothing for someone who is not an organizer", async (_name, run) => {
    requireOrganizer.mockRejectedValue(new Error("NEXT_REDIRECT /forbidden"));
    await expect(run()).rejects.toThrow("NEXT_REDIRECT /forbidden");
    expect(dbCalls()).toBe(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("saveWindow", () => {
  it("sends only the parsed fields to save_meeting_window", async () => {
    const result = await window({ org_id: "a0000000-0000-4000-8000-000000000002", p_event_id: "smuggled" });
    expect(result).toEqual({ ok: true, message: "Window added: 12 slots." });
    expect(rpcCalls).toEqual([
      {
        name: "save_meeting_window",
        args: { p_event_id: EVENT, p_window_id: null, p_day: "2026-12-11", p_start_time: "09:00", p_end_time: "12:00", p_slot_minutes: 15, p_breaks: [] },
      },
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/organize/schedule");
  });

  it("updates a window when an id is given", async () => {
    expect(await window({ windowId: WINDOW, endTime: "10:00", slotMinutes: 20 })).toEqual({ ok: true, message: "Window updated: 3 slots." });
    expect((rpcCalls[0].args as { p_window_id: string }).p_window_id).toBe(WINDOW);
  });

  it.each([
    ["an event id that is not a uuid", { eventId: "1; drop table networking.events" }, /Pick an event/],
    ["a window id that is not a uuid", { windowId: "' or 1=1 --" }, /./],
    ["a day that is not a date", { day: "10/12/2026" }, /Pick a day/],
    ["a day that does not exist (fix: was a database error)", { day: "2026-02-30" }, /Pick a day/],
    ["a time that is not HH:mm", { startTime: "9am" }, /start time/],
    ["24:00", { endTime: "24:00" }, /end time/],
    ["an end before the start", { startTime: "12:00", endTime: "09:00" }, /end after it starts/],
    ["a slot length below 10 minutes", { slotMinutes: 5 }, /10 to 60/],
    ["a slot length above 60 minutes", { slotMinutes: 90 }, /10 to 60/],
    ["a slot length that does not fit", { slotMinutes: 25 }, /does not fit/],
    ["a slot length that is not a number", { slotMinutes: "fifteen" }, /slot length/],
    ["a fractional slot length", { slotMinutes: 12.5 }, /whole number/],
    ["a huge slot length", { slotMinutes: 1e9 }, /10 to 60/],
  ])("refuses %s before the database is called", async (_name, patch, message) => {
    const result = await window(patch);
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(message);
    expect(dbCalls()).toBe(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([
    ["NW008", SCHEDULE_ERRORS.windowOverlap],
    ["23P01", SCHEDULE_ERRORS.windowOverlap],
    ["NW004", SCHEDULE_ERRORS.windowLocked],
    ["23514", SCHEDULE_ERRORS.windowInvalid],
    ["NW003", NOT_ALLOWED],
    ["42501", NOT_ALLOWED],
    ["XX000", GENERIC],
  ])("maps database error %s to a fixed message", async (code, expected) => {
    results["rpc.save_meeting_window"] = { error: { code, message: RAW } };
    const result = await window();
    expect(result).toEqual({ ok: false, message: expected });
    expect(result.message).not.toContain("networking");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("deleteWindow", () => {
  it("deletes by id through RLS", async () => {
    expect(await deleteWindow({ id: WINDOW })).toEqual({ ok: true, message: "Window deleted with its slots." });
    expect(calls).toContainEqual({ table: "meeting_windows", method: "eq", args: ["id", WINDOW] });
  });

  it("refuses an id that is not a uuid without calling the database", async () => {
    expect(await deleteWindow({ id: "*" })).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(dbCalls()).toBe(0);
  });

  it("answers 'not allowed' when RLS hides the window (another org's event)", async () => {
    results["meeting_windows.delete"] = { data: [], error: null };
    expect(await deleteWindow({ id: WINDOW })).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each(["NW004", "23503"])("explains that a booked window is locked (%s)", async (code) => {
    results["meeting_windows.delete"] = { error: { code, message: RAW } };
    expect(await deleteWindow({ id: WINDOW })).toEqual({ ok: false, message: SCHEDULE_ERRORS.windowLocked });
  });
});

describe("createLocation", () => {
  beforeEach(() => {
    results["locations.select"] = { data: [{ id: LOCATION, name: "Table 1", sort_order: 4 }], error: null };
    results["locations.insert"] = { error: null };
  });

  it("inserts the trimmed name at the end of the list, and nothing else", async () => {
    expect(await createLocation({ eventId: EVENT, name: "  Room A  " })).toEqual({ ok: true, message: 'Location "Room A" added.' });
    expect(calls).toContainEqual({ table: "locations", method: "insert", args: [{ event_id: EVENT, name: "Room A", sort_order: 5, reserved_group_id: null }] });
  });

  it("refuses a name another location already has (any case) before inserting", async () => {
    expect(await createLocation({ eventId: EVENT, name: " table 1 " })).toEqual({ ok: false, message: SCHEDULE_ERRORS.locationTaken });
    expect(calls.some((c) => c.method === "insert")).toBe(false);
  });

  it.each([
    ["an empty name", { eventId: EVENT, name: "   " }],
    ["a name over 100 characters", { eventId: EVENT, name: "x".repeat(101) }],
    ["an event id that is not a uuid", { eventId: "event-1", name: "Table 9" }],
  ])("refuses %s before the database is called", async (_name, input) => {
    expect((await createLocation(input)).ok).toBe(false);
    expect(dbCalls()).toBe(0);
  });

  it.each([
    ["23505", SCHEDULE_ERRORS.locationTaken],
    ["42501", NOT_ALLOWED],
    ["XX000", GENERIC],
  ])("maps insert error %s to a fixed message", async (code, expected) => {
    results["locations.insert"] = { error: { code, message: RAW } };
    expect(await createLocation({ eventId: EVENT, name: "Table 9" })).toEqual({ ok: false, message: expected });
  });

  it("does not show a failed read's raw message", async () => {
    results["locations.select"] = { data: null, error: { code: "XX000", message: RAW } };
    expect(await createLocation({ eventId: EVENT, name: "Table 9" })).toEqual({ ok: false, message: GENERIC });
  });
});

describe("renameLocation / setLocationActive / deleteLocation", () => {
  it("renames with only the new name", async () => {
    expect(await renameLocation({ id: LOCATION, name: " Table 10 " })).toEqual({ ok: true, message: "Location renamed." });
    expect(calls).toContainEqual({ table: "locations", method: "update", args: [{ name: "Table 10" }] });
    expect(calls).toContainEqual({ table: "locations", method: "eq", args: ["id", LOCATION] });
  });

  it("toggles only the active flag, and accepts only a real boolean", async () => {
    expect((await setLocationActive({ id: LOCATION, active: false })).ok).toBe(true);
    expect(calls).toContainEqual({ table: "locations", method: "update", args: [{ active: false }] });
    calls.length = 0;
    expect(await setLocationActive({ id: LOCATION, active: "false" as unknown as boolean })).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(dbCalls()).toBe(0);
  });

  it.each([
    ["renameLocation", () => renameLocation({ id: LOCATION, name: "Table 10" })],
    ["setLocationActive", () => setLocationActive({ id: LOCATION, active: true })],
    ["deleteLocation", () => deleteLocation({ id: LOCATION })],
  ])("%s answers 'not allowed' when RLS hides the location", async (_name, run) => {
    results["locations.update"] = { data: [], error: null };
    results["locations.delete"] = { data: [], error: null };
    expect(await run()).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([
    ["renameLocation", () => renameLocation({ id: "nope", name: "Table 10" })],
    ["setLocationActive", () => setLocationActive({ id: "nope", active: true })],
    ["deleteLocation", () => deleteLocation({ id: "nope" })],
  ])("%s refuses an id that is not a uuid without calling the database", async (_name, run) => {
    expect((await run()).ok).toBe(false);
    expect(dbCalls()).toBe(0);
  });

  it("explains that a location with meetings cannot be deleted", async () => {
    results["locations.delete"] = { error: { code: "23503", message: RAW } };
    expect(await deleteLocation({ id: LOCATION })).toEqual({ ok: false, message: SCHEDULE_ERRORS.locationInUse });
  });

  it("explains a rename onto a taken name", async () => {
    results["locations.update"] = { error: { code: "23505", message: RAW } };
    expect(await renameLocation({ id: LOCATION, name: "Table 2" })).toEqual({ ok: false, message: SCHEDULE_ERRORS.locationTaken });
  });
});
