// NET-03-2: group, rule and assignment actions. The session is checked first, bad input never
// reaches the database, RLS refusals become one "not allowed" answer, and no database text is shown.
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

import { createGroup, deleteGroup, moveGroup, renameGroup, setAttendeeGroup, setGroupRule } from "./actions";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const BUYER = "f0000000-0000-4000-8000-000000000001";
const SELLER = "f0000000-0000-4000-8000-000000000002";
const PERSON = "c0000000-0000-4000-8000-000000000001";
const NOT_ALLOWED = "You are not allowed to do this.";
const RULE = { eventId: EVENT, fromGroupId: BUYER, toGroupId: SELLER, allowed: true };
const SETUP_NOT_ALLOWED = "Only owners and admins can change groups and rules.";

beforeEach(() => {
  db = fakeSupabase();
  // can_configure_event: the caller is owner/admin unless a test says otherwise.
  db.rpc.mockResolvedValue({ data: true, error: null });
  signedIn = true;
  revalidatePath.mockClear();
});

const argsOf = (call: { chain: string[]; args: unknown[][] }, method: string) => call.args[call.chain.indexOf(method)];

describe("session and input", () => {
  it("needs a signed-in organizer and touches nothing without one", async () => {
    signedIn = false;
    await expect(createGroup({ eventId: EVENT, name: "Buyer" })).rejects.toThrow("REDIRECT:/login");
    await expect(setGroupRule(RULE)).rejects.toThrow("REDIRECT:/login");
    await expect(setAttendeeGroup({ eventId: EVENT, attendeeId: PERSON, groupId: BUYER })).rejects.toThrow("REDIRECT:/login");
    expect(db.calls).toHaveLength(0);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["an empty group name", () => createGroup({ eventId: EVENT, name: "   " })],
    ["a bad event id", () => createGroup({ eventId: "nope", name: "Buyer" })],
    ["an overlong name", () => renameGroup({ id: BUYER, name: "x".repeat(101) })],
    ["a bad direction", () => moveGroup({ id: BUYER, direction: "left" as "up" })],
    ["a bad group id", () => deleteGroup({ id: "1; drop table" })],
    ["a rule without a boolean", () => setGroupRule({ ...RULE, allowed: "yes" as unknown as boolean })],
    ["a bad attendee id", () => setAttendeeGroup({ eventId: EVENT, attendeeId: "x", groupId: BUYER })],
  ])("rejects %s before any query", async (_label, call) => {
    const result = await call();
    expect(result.ok).toBe(false);
    expect(db.calls).toHaveLength(0);
    expect(db.rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("groups", () => {
  it("refuses staff adding or reordering groups before any write (bug #90)", async () => {
    db.rpc.mockResolvedValue({ data: false, error: null });
    db.tables.attendee_groups = (chain) =>
      chain.includes("maybeSingle") ? { data: { event_id: EVENT }, error: null } : { data: [], error: null };
    expect(await createGroup({ eventId: EVENT, name: "Press" })).toEqual({ ok: false, message: SETUP_NOT_ALLOWED });
    expect(await moveGroup({ id: SELLER, direction: "up" })).toEqual({ ok: false, message: SETUP_NOT_ALLOWED });
    expect(db.rpc).toHaveBeenCalledWith("can_configure_event", { event: EVENT });
    expect(db.writes()).toHaveLength(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("adds a group at the end with a normalized name", async () => {
    db.tables.attendee_groups = (chain) =>
      chain.includes("insert") ? { data: null, error: null } : { data: [{ id: BUYER, name: "Buyer", sort_order: 4 }], error: null };
    expect(await createGroup({ eventId: EVENT, name: "  Media   partner " })).toEqual({ ok: true, message: 'Group "Media partner" added.' });
    const [insert] = db.writes();
    expect(argsOf(insert, "insert")).toEqual([{ event_id: EVENT, name: "Media partner", sort_order: 5 }]);
    expect(revalidatePath).toHaveBeenCalledWith("/organize/interests/groups");
  });

  it("refuses a name already used in the event, before inserting", async () => {
    db.tables.attendee_groups = { data: [{ id: BUYER, name: "Buyer", sort_order: 1 }], error: null };
    const result = await createGroup({ eventId: EVENT, name: " BUYER" });
    expect(result).toEqual({ ok: false, message: 'A group named "BUYER" already exists in this event. Pick another name.' });
    expect(db.writes()).toHaveLength(0);
  });

  it("explains a rename that clashes (23505) without database text", async () => {
    db.tables.attendee_groups = { data: null, error: { code: "23505", message: "duplicate key attendee_groups_event_name_key" } };
    const result = await renameGroup({ id: BUYER, name: "Seller" });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("attendee_groups_event_name_key");
  });

  it("answers not allowed when RLS hides the group", async () => {
    db.tables.attendee_groups = { data: [], error: null };
    expect(await renameGroup({ id: BUYER, name: "Buyers" })).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(await deleteGroup({ id: BUYER })).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("deletes a group by id", async () => {
    db.tables.attendee_groups = { data: [{ id: BUYER }], error: null };
    expect(await deleteGroup({ id: BUYER })).toEqual({ ok: true, message: "Group deleted." });
    const [call] = db.writes();
    expect(call.chain).toEqual(["delete", "eq", "select"]);
    expect(argsOf(call, "eq")).toEqual(["id", BUYER]);
  });

  // NET-03-3: the database refuses to delete a group that still has attendees (NW019). The answer
  // must say what to do, show nothing from the database, and leave the pages as they were.
  it("blocks deleting a group that still has attendees, with a clear message and no database text", async () => {
    db.tables.attendee_groups = {
      data: null,
      error: { code: "NW019", message: 'this group still has attendees (table "attendee_groups")' },
    };
    const result = await deleteGroup({ id: BUYER });
    expect(result).toEqual({
      ok: false,
      message: "This group still has people in it. Move them to another group (or to no group) first, then delete it.",
    });
    expect(JSON.stringify(result)).not.toMatch(/attendee_groups|table/);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("reorders by swapping with the neighbour", async () => {
    db.tables.attendee_groups = (chain) =>
      chain.includes("maybeSingle")
        ? { data: { event_id: EVENT }, error: null }
        : chain.includes("update")
          ? { data: null, error: null }
          : { data: [{ id: BUYER, name: "Buyer", sort_order: 1 }, { id: SELLER, name: "Seller", sort_order: 2 }], error: null };
    expect(await moveGroup({ id: SELLER, direction: "up" })).toEqual({ ok: true, message: "Seller moved up." });
    expect(db.writes().map((w) => argsOf(w, "update"))).toEqual([[{ sort_order: 1 }], [{ sort_order: 2 }]]);
  });
});

describe("setGroupRule", () => {
  // Bug #90: staff (can_manage_event, but not owner/admin) could untick a rule and it was saved.
  it("checks the caller is owner/admin of the event and writes nothing otherwise", async () => {
    db.rpc.mockResolvedValueOnce({ data: false, error: null });
    expect(await setGroupRule(RULE)).toEqual({ ok: false, message: SETUP_NOT_ALLOWED });
    expect(db.rpc).toHaveBeenCalledWith("can_configure_event", { event: EVENT });
    expect(db.rpc).not.toHaveBeenCalledWith("can_manage_event", expect.anything());
    expect(db.writes()).toHaveLength(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("refuses staff unticking a rule (the bug's journey step) without deleting anything", async () => {
    db.rpc.mockResolvedValueOnce({ data: false, error: null });
    expect(await setGroupRule({ ...RULE, allowed: false })).toEqual({ ok: false, message: SETUP_NOT_ALLOWED });
    expect(db.writes()).toHaveLength(0);
  });

  it("shows no database text when the role check fails", async () => {
    db.rpc.mockResolvedValueOnce({ data: null, error: { code: "XX000", message: "function can_configure_event failed" } });
    const result = await setGroupRule(RULE);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("can_configure_event");
    expect(db.writes()).toHaveLength(0);
  });

  it("inserts the directional rule when a box is ticked", async () => {
    db.rpc.mockResolvedValueOnce({ data: true, error: null });
    const result = await setGroupRule(RULE);
    expect(result).toEqual({ ok: true, message: "Rule saved. It applies to new requests now; pending requests stay." });
    const [call] = db.writes();
    expect(call.table).toBe("group_rules");
    expect(argsOf(call, "insert")).toEqual([{ event_id: EVENT, from_group_id: BUYER, to_group_id: SELLER }]);
  });

  it("treats a rule that already exists as saved", async () => {
    db.rpc.mockResolvedValueOnce({ data: true, error: null });
    db.tables.group_rules = { data: null, error: { code: "23505" } };
    expect((await setGroupRule(RULE)).ok).toBe(true);
  });

  it("explains a group that was deleted meanwhile", async () => {
    db.rpc.mockResolvedValueOnce({ data: true, error: null });
    db.tables.group_rules = { data: null, error: { code: "23503", message: "group_rules_to_fk" } };
    expect(await setGroupRule(RULE)).toEqual({ ok: false, message: "That group no longer exists. Refresh the page." });
  });

  it("deletes only that one direction when a box is unticked, and never touches requests", async () => {
    db.rpc.mockResolvedValueOnce({ data: true, error: null });
    expect((await setGroupRule({ ...RULE, allowed: false })).ok).toBe(true);
    const writes = db.writes();
    expect(writes).toHaveLength(1);
    expect(writes[0].table).toBe("group_rules");
    expect(writes[0].chain).toEqual(["delete", "eq", "eq", "eq"]);
    expect(writes[0].args.slice(1)).toEqual([["event_id", EVENT], ["from_group_id", BUYER], ["to_group_id", SELLER]]);
    expect(db.calls.some((c) => c.table === "meeting_requests")).toBe(false);
  });
});

describe("setAttendeeGroup", () => {
  it("sets the one group of an attendee of this event", async () => {
    db.tables.attendees = { data: [{ id: PERSON, name: "Sample Attendee 01" }], error: null };
    expect(await setAttendeeGroup({ eventId: EVENT, attendeeId: PERSON, groupId: SELLER })).toEqual({
      ok: true,
      message: "Sample Attendee 01 moved to the new group.",
    });
    const [call] = db.writes();
    expect(argsOf(call, "update")).toEqual([{ group_id: SELLER }]);
    expect(call.args.filter((_, i) => call.chain[i] === "eq")).toEqual([["id", PERSON], ["event_id", EVENT]]);
    expect(JSON.stringify(call.args)).not.toContain("email");
  });

  it("takes an attendee out of their group with null", async () => {
    db.tables.attendees = { data: [{ id: PERSON, name: "Sample Attendee 01" }], error: null };
    expect(await setAttendeeGroup({ eventId: EVENT, attendeeId: PERSON, groupId: null })).toEqual({
      ok: true,
      message: "Sample Attendee 01 now has no group.",
    });
  });

  it("answers not allowed when RLS updates no row", async () => {
    db.tables.attendees = { data: [], error: null };
    expect(await setAttendeeGroup({ eventId: EVENT, attendeeId: PERSON, groupId: SELLER })).toEqual({ ok: false, message: NOT_ALLOWED });
  });

  it("explains a group of another event or a deleted group", async () => {
    db.tables.attendees = { data: null, error: { code: "23503", message: "attendees_group_fk" } };
    expect(await setAttendeeGroup({ eventId: EVENT, attendeeId: PERSON, groupId: SELLER })).toEqual({
      ok: false,
      message: "That group no longer exists. Refresh the page.",
    });
  });
});
