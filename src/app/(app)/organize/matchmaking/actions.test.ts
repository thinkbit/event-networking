// NET-04-5: the weight and pin actions. The session is checked first, bad input never reaches the
// database, staff (who may preview but not edit) get one "not allowed" answer, and no database text
// is ever shown.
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

import { pinPerson, saveWeights, unpinPerson } from "./actions";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const PERSON = "c0000000-0000-4000-8000-000000000010";
const GROUP = "f0000000-0000-4000-8000-000000000001";
const PIN = "99000000-0000-4000-8000-000000000001";
const WEIGHTS = { eventId: EVENT, sharedInterest: 3, offerMeetsSeek: 5, groupPair: 0 };
const NOT_ALLOWED = "Only owners and admins can change matchmaking. Staff can preview recommendations.";
const INVALID = "That request was not valid. Refresh the page and try again.";

const respond = (table: string, error: { code: string; message?: string } | null, data: unknown = null) => {
  db.tables[table] = { data, error };
};

beforeEach(() => {
  db = fakeSupabase();
  signedIn = true;
  revalidatePath.mockClear();
});

describe("saveWeights", () => {
  it("needs a signed-in organizer and touches nothing without one", async () => {
    signedIn = false;
    await expect(saveWeights(WEIGHTS)).rejects.toThrow("REDIRECT:/login");
    expect(db.calls).toHaveLength(0);
  });

  it("upserts the three weights for the event and refreshes the pages", async () => {
    expect(await saveWeights(WEIGHTS)).toEqual({ ok: true, message: "Weights saved. Recommendations use them from now on." });
    const [call] = db.writes();
    expect(call.table).toBe("matchmaking_settings");
    expect(call.chain).toContain("upsert");
    expect(call.args[call.chain.indexOf("upsert")]).toEqual([
      { event_id: EVENT, weight_shared_interest: 3, weight_offer_meets_seek: 5, weight_group_pair: 0 },
      { onConflict: "event_id" },
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/organize/matchmaking");
    expect(revalidatePath).toHaveBeenCalledWith("/recommendations", "layout");
  });

  it("never sends who changed it or when (the database stamps that)", async () => {
    await saveWeights({ ...WEIGHTS, updatedBy: "b0000000-0000-4000-8000-000000000003" } as never);
    const [call] = db.writes();
    expect(JSON.stringify(call.args)).not.toContain("updated_by");
    expect(JSON.stringify(call.args)).not.toContain("b0000000-0000-4000-8000-000000000003");
  });

  it.each([
    ["above 5", { sharedInterest: 6 }],
    ["negative", { offerMeetsSeek: -1 }],
    ["a fraction", { groupPair: 1.5 }],
    ["empty", { sharedInterest: "" }],
    ["null", { groupPair: null }],
    ["text", { offerMeetsSeek: "ten" }],
  ])("rejects a weight that is %s, before any query", async (_label, patch) => {
    const result = await saveWeights({ ...WEIGHTS, ...patch } as never);
    expect(result).toEqual({ ok: false, message: "Enter a whole number from 0 to 5." });
    expect(db.calls).toHaveLength(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("rejects a bad event id before any query", async () => {
    const result = await saveWeights({ ...WEIGHTS, eventId: "x'; drop table networking.events; --" });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("drop table"); // the rejected value is never repeated
    expect(db.calls).toHaveLength(0);
  });

  it("gives staff (refused by row-level security) one fixed answer", async () => {
    respond("matchmaking_settings", { code: "42501", message: 'new row violates row-level security policy for table "matchmaking_settings"' });
    const result = await saveWeights(WEIGHTS);
    expect(result).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(JSON.stringify(result)).not.toContain("matchmaking_settings");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("never shows database text", async () => {
    respond("matchmaking_settings", { code: "XX000", message: 'relation "networking.secret" is broken' });
    const result = await saveWeights(WEIGHTS);
    expect(result).toEqual({ ok: false, message: "Something went wrong. Please try again." });
  });
});

describe("pinPerson", () => {
  const input = { eventId: EVENT, attendeeId: PERSON, groupId: GROUP };

  it("needs a signed-in organizer and touches nothing without one", async () => {
    signedIn = false;
    await expect(pinPerson(input)).rejects.toThrow("REDIRECT:/login");
    expect(db.calls).toHaveLength(0);
  });

  it("inserts the pin for the event, the person and the group", async () => {
    const result = await pinPerson(input);
    expect(result.ok).toBe(true);
    const [call] = db.writes();
    expect(call.table).toBe("matchmaking_pins");
    expect(call.args[call.chain.indexOf("insert")]).toEqual([{ event_id: EVENT, attendee_id: PERSON, to_group_id: GROUP }]);
    expect(revalidatePath).toHaveBeenCalledWith("/recommendations", "layout");
  });

  it.each([
    ["a bad person id", { attendeeId: "nope" }],
    ["a bad group id", { groupId: "" }],
    ["a bad event id", { eventId: "1" }],
  ])("rejects %s before any query", async (_label, patch) => {
    expect(await pinPerson({ ...input, ...patch })).toEqual({ ok: false, message: INVALID });
    expect(db.calls).toHaveLength(0);
  });

  it("rejects missing fields and non-objects", async () => {
    for (const bad of [{}, null, [], { eventId: EVENT }]) {
      expect((await pinPerson(bad as never)).ok).toBe(false);
    }
    expect(db.calls).toHaveLength(0);
  });

  it("answers staff with the fixed 'only owners and admins' message", async () => {
    respond("matchmaking_pins", { code: "42501", message: "row-level security" });
    expect(await pinPerson(input)).toEqual({ ok: false, message: NOT_ALLOWED });
  });

  it("explains a pin that already exists", async () => {
    respond("matchmaking_pins", { code: "23505", message: 'duplicate key value violates unique constraint "matchmaking_pins_once_key"' });
    const result = await pinPerson(input);
    expect(result).toEqual({ ok: false, message: "That person is already featured to this group." });
    expect(JSON.stringify(result)).not.toContain("matchmaking_pins_once_key");
  });

  it("explains a person or group of another event without naming either", async () => {
    respond("matchmaking_pins", { code: "23503", message: `Key (event_id, attendee_id)=(${EVENT}, ${PERSON}) is not present in table "attendees"` });
    const result = await pinPerson(input);
    expect(result).toEqual({ ok: false, message: "That person or group is not in this event." });
    expect(JSON.stringify(result)).not.toContain(PERSON);
  });
});

describe("unpinPerson", () => {
  const input = { eventId: EVENT, pinId: PIN };

  it("needs a signed-in organizer and touches nothing without one", async () => {
    signedIn = false;
    await expect(unpinPerson(input)).rejects.toThrow("REDIRECT:/login");
    expect(db.calls).toHaveLength(0);
  });

  it("deletes that pin of that event only", async () => {
    respond("matchmaking_pins", null, [{ id: PIN }]);
    expect(await unpinPerson(input)).toEqual({ ok: true, message: "Pin removed." });
    const [call] = db.writes();
    expect(call.chain).toEqual(["delete", "eq", "eq", "select"]);
    expect(call.args.slice(1, 3)).toEqual([["event_id", EVENT], ["id", PIN]]);
  });

  it("tells staff 'not allowed' when row-level security deleted nothing", async () => {
    respond("matchmaking_pins", null, []);
    expect(await unpinPerson(input)).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("rejects a bad id before any query", async () => {
    expect(await unpinPerson({ eventId: EVENT, pinId: "../" })).toEqual({ ok: false, message: INVALID });
    expect(db.calls).toHaveLength(0);
  });

  it("never shows database text", async () => {
    respond("matchmaking_pins", { code: "XX000", message: "boom: secret" });
    expect(await unpinPerson(input)).toEqual({ ok: false, message: "Something went wrong. Please try again." });
  });
});
