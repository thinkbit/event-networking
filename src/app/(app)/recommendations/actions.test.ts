// NET-04-3: authorization, validation and error handling of the skip / save / unsave server actions.
// Nothing reaches the database for a bad input, a missing session or an unavailable person, and no
// answer ever repeats database text or an id.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NETWORKING_ERRORS } from "@/lib/domain/errors";
import { fakeSupabase } from "@/test/fake-supabase";

let db = fakeSupabase();
const revalidatePath = vi.fn();
let signedIn = true;

vi.mock("@/lib/auth/session", () => ({
  requireUser: async () => {
    if (!signedIn) throw new Error("REDIRECT:/login");
    return { id: "b0000000-0000-4000-8000-000000000011" };
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));

import { restoreSkipped, updateRecommendation } from "./actions";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const OTHER = "c0000000-0000-4000-8000-000000000002";
const ME = "c0000000-0000-4000-8000-000000000001";

const fails = (code: string, message = "") =>
  db.rpc.mockImplementation(async () => ({ data: null, error: { code, message } }));

beforeEach(() => {
  db = fakeSupabase();
  signedIn = true;
  revalidatePath.mockClear();
});

describe("updateRecommendation: authorization", () => {
  it("does nothing without a session", async () => {
    signedIn = false;
    await expect(updateRecommendation({ eventId: EVENT, otherId: OTHER, action: "save" })).rejects.toThrow("REDIRECT:/login");
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.calls).toHaveLength(0);
  });

  it("sends only the event, the person and the action: never an attendee id of the caller", async () => {
    await updateRecommendation({ eventId: EVENT, otherId: OTHER, action: "save", attendeeId: ME, me: ME } as never);
    expect(db.rpc).toHaveBeenCalledTimes(1);
    expect(db.rpc).toHaveBeenCalledWith("set_recommendation_action", { p_event: EVENT, p_other: OTHER, p_action: "saved" });
    expect(db.calls).toHaveLength(0); // no direct table write: the function derives "me" from the session
  });

  it.each([
    ["save", "saved"],
    ["skip", "skipped"],
    ["unsave", "unsaved"],
    ["unskip", "unskipped"],
  ] as const)("maps %s to %s", async (action, stored) => {
    const result = await updateRecommendation({ eventId: EVENT, otherId: OTHER, action });
    expect(result.ok).toBe(true);
    expect(db.rpc).toHaveBeenCalledWith("set_recommendation_action", { p_event: EVENT, p_other: OTHER, p_action: stored });
    expect(revalidatePath).toHaveBeenCalledWith("/recommendations");
    expect(revalidatePath).toHaveBeenCalledWith("/recommendations/saved");
  });
});

describe("updateRecommendation: messages (NET-04-4)", () => {
  it.each([
    ["save", "Saved. Find them in your saved list."],
    ["skip", "Skipped."],
    ["unsave", "Removed from your saved list."],
    ["unskip", "Skip undone. They are back in your recommendations."],
  ] as const)("answers %s with a plain sentence", async (action, message) => {
    expect(await updateRecommendation({ eventId: EVENT, otherId: OTHER, action })).toEqual({ ok: true, message });
  });

  it("undoes a skip through the same function, never a direct table write", async () => {
    await updateRecommendation({ eventId: EVENT, otherId: OTHER, action: "unskip" });
    expect(db.rpc).toHaveBeenCalledTimes(1);
    expect(db.calls).toHaveLength(0);
  });
});

describe("updateRecommendation: validation", () => {
  it.each([
    ["a bad event id", { eventId: "nope", otherId: OTHER, action: "save" }],
    ["a bad person id", { eventId: EVENT, otherId: "../../etc", action: "save" }],
    ["an unknown action", { eventId: EVENT, otherId: OTHER, action: "like" }],
    ["a stored value instead of an action", { eventId: EVENT, otherId: OTHER, action: "saved" }],
    ["missing fields", { eventId: EVENT }],
    ["nothing at all", {}],
    ["an array instead of an object", []],
    ["null", null],
  ])("rejects %s before any query", async (_label, input) => {
    const result = await updateRecommendation(input as never);
    expect(result).toEqual({ ok: false, message: "That request was not valid. Refresh the page and try again." });
    expect(db.rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("updateRecommendation: errors never leak", () => {
  it("gives NW005 one fixed message for a person in another event, a made-up id, a hidden or a blocked person", async () => {
    fails("NW005", `attendee ${OTHER} not found in event ${EVENT}`);
    const result = await updateRecommendation({ eventId: EVENT, otherId: OTHER, action: "save" });
    expect(result).toEqual({ ok: false, message: "That person is not available to you in this event." });
    expect(JSON.stringify(result)).not.toContain(OTHER);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("maps NW003 and a row-level-security error to the standard 'not allowed' message", async () => {
    fails("NW003");
    expect((await updateRecommendation({ eventId: EVENT, otherId: OTHER, action: "skip" })).message).toBe(NETWORKING_ERRORS.NW003);
    fails("42501", 'new row violates row-level security policy for table "recommendation_actions"');
    expect((await updateRecommendation({ eventId: EVENT, otherId: OTHER, action: "skip" })).message).toBe(NETWORKING_ERRORS.NW003);
  });

  it("never shows database text", async () => {
    fails("XX000", 'duplicate key value violates unique constraint "recommendation_actions_pkey"');
    const result = await updateRecommendation({ eventId: EVENT, otherId: OTHER, action: "save" });
    expect(result).toEqual({ ok: false, message: "Something went wrong. Please try again." });
  });
});

describe("restoreSkipped", () => {
  it("does nothing without a session", async () => {
    signedIn = false;
    await expect(restoreSkipped({ eventId: EVENT })).rejects.toThrow("REDIRECT:/login");
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it.each([{ eventId: "nope" }, {}, null])("rejects a bad input (%j) before any query", async (input) => {
    expect((await restoreSkipped(input as never)).ok).toBe(false);
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.writes()).toHaveLength(0);
  });

  it("refuses a caller who has not joined the event and deletes nothing", async () => {
    db.rpc.mockResolvedValue({ data: null, error: null });
    expect(await restoreSkipped({ eventId: EVENT })).toEqual({ ok: false, message: NETWORKING_ERRORS.NW003 });
    expect(db.writes()).toHaveLength(0);
  });

  it("deletes only the caller's skips in that event", async () => {
    db.rpc.mockResolvedValue({ data: ME, error: null });
    expect((await restoreSkipped({ eventId: EVENT })).ok).toBe(true);
    const [write] = db.writes();
    expect(write.table).toBe("recommendation_actions");
    const eqs = write.chain.flatMap((m, i) => (m === "eq" ? [write.args[i]] : []));
    expect(eqs).toEqual([
      ["event_id", EVENT],
      ["attendee_id", ME],
      ["action", "skipped"],
    ]);
  });

  it("never shows database text", async () => {
    db.rpc.mockResolvedValue({ data: ME, error: null });
    db.tables.recommendation_actions = { data: null, error: { code: "XX000", message: "relation networking.recommendation_actions is broken" } };
    expect(await restoreSkipped({ eventId: EVENT })).toEqual({ ok: false, message: "Something went wrong. Please try again." });
  });
});
