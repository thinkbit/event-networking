import { beforeEach, describe, expect, it, vi } from "vitest";

const requireUser = vi.fn();
const revalidatePath = vi.fn();
const loadMyAttendances = vi.fn();

// A tiny stand-in for the query builder: records every call and resolves with the queued result.
type Result = { data?: unknown; error: { code: string; message?: string } | null };
const calls: Array<{ table: string; method: string; args: unknown[] }> = [];
const results: Record<string, Result> = {};

function builder(table: string) {
  const chain: Record<string, unknown> = {};
  for (const method of ["select", "eq", "insert", "delete"]) {
    chain[method] = (...args: unknown[]) => {
      calls.push({ table, method, args });
      return chain;
    };
  }
  chain.maybeSingle = () => Promise.resolve(results[`${table}.select`]);
  chain.then = (resolve: (value: Result) => unknown) => {
    const write = calls.findLast((c) => c.table === table && (c.method === "insert" || c.method === "delete"));
    return Promise.resolve(results[`${table}.${write?.method}`] ?? { error: null }).then(resolve);
  };
  return chain;
}

vi.mock("@/lib/auth/session", () => ({ requireUser: () => requireUser() }));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => revalidatePath(path) }));
vi.mock("@/lib/attendee/attendance", () => ({ loadMyAttendances: () => loadMyAttendances() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: (table: string) => builder(table) }) }));

import { setSlotAvailability } from "./actions";

const SLOT = "10000000-0000-4000-8000-000000000001";
const EVENT = "e0000000-0000-4000-8000-000000000001";
const ME = "c0000000-0000-4000-8000-000000000004";
const FUTURE = "2099-12-10T01:00:00Z";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const block = (fields: Record<string, string> = {}) => setSlotAvailability({}, form({ slotId: SLOT, blocked: "true", ...fields }));

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  for (const key of Object.keys(results)) delete results[key];
  requireUser.mockResolvedValue({ id: "user-4" });
  loadMyAttendances.mockResolvedValue([{ attendeeId: ME, event: { id: EVENT } }]);
  results["slots.select"] = { data: { id: SLOT, event_id: EVENT, starts_at: FUTURE }, error: null };
});

describe("setSlotAvailability", () => {
  it("requires a signed-in user before anything else", async () => {
    requireUser.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(block()).rejects.toThrow("NEXT_REDIRECT /login");
    expect(calls).toHaveLength(0);
  });

  it("blocks the slot as the caller's own attendee row in the slot's event", async () => {
    expect(await block()).toEqual({ ok: true });
    expect(calls).toContainEqual({ table: "availability_blocks", method: "insert", args: [{ event_id: EVENT, attendee_id: ME, slot_id: SLOT }] });
    expect(revalidatePath).toHaveBeenCalledWith("/availability");
    expect(revalidatePath).toHaveBeenCalledWith("/requests");
  });

  it("unblocks only the caller's own row for that slot", async () => {
    expect(await block({ blocked: "false" })).toEqual({ ok: true });
    expect(calls).toContainEqual({ table: "availability_blocks", method: "delete", args: [] });
    expect(calls).toContainEqual({ table: "availability_blocks", method: "eq", args: ["attendee_id", ME] });
    expect(calls).toContainEqual({ table: "availability_blocks", method: "eq", args: ["slot_id", SLOT] });
  });

  it("ignores any posted attendee or event id", async () => {
    await block({ attendeeId: "c0000000-0000-4000-8000-000000000099", eventId: "e0000000-0000-4000-8000-000000000099" });
    const insert = calls.find((c) => c.method === "insert");
    expect(insert?.args[0]).toEqual({ event_id: EVENT, attendee_id: ME, slot_id: SLOT });
  });

  it.each([["a slot id that is not a uuid", { slotId: "1 or 1=1" }], ["an unknown state", { blocked: "maybe" }]])(
    "rejects %s before the database is called",
    async (_name, fields) => {
      expect((await block(fields)).error).toMatch(/not valid/);
      expect(calls).toHaveLength(0);
    },
  );

  it("uses the attendee row of the slot's own event when the caller joined several events (NET-05-3)", async () => {
    const OTHER_EVENT = "e0000000-0000-4000-8000-000000000002";
    const MY_ROW_THERE = "c5000000-0000-4000-8000-000000000004";
    loadMyAttendances.mockResolvedValue([
      { attendeeId: ME, event: { id: EVENT } },
      { attendeeId: MY_ROW_THERE, event: { id: OTHER_EVENT } },
    ]);
    results["slots.select"] = { data: { id: SLOT, event_id: OTHER_EVENT, starts_at: FUTURE }, error: null };
    expect(await block({ eventId: EVENT, attendeeId: ME })).toEqual({ ok: true });
    expect(calls.find((c) => c.method === "insert")?.args[0]).toEqual({ event_id: OTHER_EVENT, attendee_id: MY_ROW_THERE, slot_id: SLOT });
  });

  it("refuses a slot the caller cannot see, or of an event they have not joined", async () => {
    results["slots.select"] = { data: null, error: null };
    expect((await block()).error).toMatch(/not valid/);
    results["slots.select"] = { data: { id: SLOT, event_id: "e0000000-0000-4000-8000-000000000002", starts_at: FUTURE }, error: null };
    expect((await block()).error).toBe("You are not allowed to do this.");
    expect(calls.some((c) => c.method === "insert")).toBe(false);
  });

  it("refuses a slot that has already started", async () => {
    results["slots.select"] = { data: { id: SLOT, event_id: EVENT, starts_at: "2020-01-01T00:00:00Z" }, error: null };
    expect((await block()).error).toMatch(/already started/);
    expect(calls.some((c) => c.method === "insert")).toBe(false);
  });

  it("tells the attendee to cancel the meeting first when the slot has one (NW020)", async () => {
    results["availability_blocks.insert"] = { error: { code: "NW020", message: "you have a meeting" } };
    expect((await block()).error).toMatch(/cancel the meeting in your agenda first/i);
  });

  it("treats an already blocked slot as done", async () => {
    results["availability_blocks.insert"] = { error: { code: "23505" } };
    expect(await block()).toEqual({ ok: true });
  });

  it("never shows raw database messages", async () => {
    results["availability_blocks.insert"] = { error: { code: "XX000", message: 'relation "networking.availability_blocks" exploded' } };
    expect((await block()).error).toBe("Something went wrong. Please try again.");
  });
});
