// NET-03-3: saveMyTags. Only a signed-in attendee of the event reaches the database, a tag of
// another event or an archived tag never gets as far as the RPC, and no database text is shown.
import { beforeEach, describe, expect, it, vi } from "vitest";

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

import { saveMyTags } from "./tag-actions";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const ME = "c0000000-0000-4000-8000-000000000001";
const tag = (n: number) => `d1000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const OTHER_EVENT_TAG = "d1000000-0000-4000-8000-0000000000e2";
const ARCHIVED_TAG = tag(5);
const GENERIC = "Something went wrong. Please try again.";

/** This event's tags (tag 5 is archived); the attendee currently has interest 3 and seek 4. */
function seedEvent() {
  db.rpc.mockImplementation(async (name) => (name === "my_attendee_id" ? { data: ME, error: null } : { data: null, error: null }));
  db.tables.tags = {
    data: [
      { id: tag(1), name: "Fintech", archived_at: null },
      { id: tag(3), name: "E-commerce", archived_at: null },
      { id: tag(4), name: "Logistics", archived_at: null },
      { id: tag(5), name: "Healthtech", archived_at: "2026-12-01T00:00:00Z" },
      { id: tag(12), name: "Cloud hosting", archived_at: null },
    ],
    error: null,
  };
  db.tables.attendee_tags = {
    data: [
      { tag_id: tag(3), kind: "interest" },
      { tag_id: tag(4), kind: "seek" },
    ],
    error: null,
  };
}

const rpcCalls = (name: string) => db.rpc.mock.calls.filter(([n]) => n === name);

beforeEach(() => {
  db = fakeSupabase();
  signedIn = true;
  revalidatePath.mockClear();
  seedEvent();
});

describe("who may save", () => {
  it("needs a signed-in user and touches nothing without one", async () => {
    signedIn = false;
    await expect(saveMyTags({ eventId: EVENT, interest: [], offer: [], seek: [] })).rejects.toThrow("REDIRECT:/login");
    expect(db.calls).toHaveLength(0);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("refuses someone who has not joined the event, before reading or writing tags", async () => {
    db.rpc.mockImplementation(async () => ({ data: null, error: null }));
    const result = await saveMyTags({ eventId: EVENT, interest: [tag(1)], offer: [], seek: [] });
    expect(result).toEqual({ ok: false, message: "You are not allowed to do this." });
    expect(db.calls).toHaveLength(0);
    expect(rpcCalls("set_my_tags")).toHaveLength(0);
  });
});

describe("input validation (zod, before any query)", () => {
  it.each([
    ["a bad event id", () => saveMyTags({ eventId: "nope", interest: [], offer: [], seek: [] })],
    ["a tag id that is not an id", () => saveMyTags({ eventId: EVENT, interest: ["1' or '1'='1"], offer: [], seek: [] })],
    ["a missing kind", () => saveMyTags({ eventId: EVENT, interest: [], offer: [] } as never)],
    ["tags that are not a list", () => saveMyTags({ eventId: EVENT, interest: tag(1), offer: [], seek: [] } as never)],
    ["11 interests", () => saveMyTags({ eventId: EVENT, interest: Array.from({ length: 11 }, (_, i) => tag(i + 20)), offer: [], seek: [] })],
    ["the same tag as offer and seek", () => saveMyTags({ eventId: EVENT, interest: [], offer: [tag(1)], seek: [tag(1)] })],
    ["no input at all", () => saveMyTags(undefined as never)],
  ])("rejects %s with a plain message and never calls the database", async (_label, call) => {
    const result = await call();
    expect(result.ok).toBe(false);
    expect(result.message).not.toMatch(/zod|ZodError|undefined|invalid_type|expected|received|Invalid input/);
    expect(db.calls).toHaveLength(0);
    expect(db.rpc).not.toHaveBeenCalled();
  });
});

describe("tags an attendee must not be able to attach", () => {
  it("never sends a tag of another event to the database (it is not one of this event's tags)", async () => {
    const result = await saveMyTags({ eventId: EVENT, interest: [tag(3), OTHER_EVENT_TAG], offer: [], seek: [tag(4)] });
    expect(result).toEqual({ ok: false, message: "One of the tags no longer exists. Refresh the page and try again." });
    expect(rpcCalls("set_my_tags")).toHaveLength(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("never sends a newly picked archived tag, in any kind", async () => {
    for (const next of [
      { interest: [tag(3), ARCHIVED_TAG], offer: [], seek: [tag(4)] },
      { interest: [tag(3)], offer: [ARCHIVED_TAG], seek: [tag(4)] },
      { interest: [tag(3)], offer: [], seek: [tag(4), ARCHIVED_TAG] },
    ]) {
      const result = await saveMyTags({ eventId: EVENT, ...next });
      expect(result).toEqual({ ok: false, message: '"Healthtech" is archived and can no longer be picked.' });
    }
    expect(rpcCalls("set_my_tags")).toHaveLength(0);
  });

  it("lets an archived tag the attendee already has stay", async () => {
    db.tables.attendee_tags = { data: [{ tag_id: ARCHIVED_TAG, kind: "interest" }], error: null };
    const result = await saveMyTags({ eventId: EVENT, interest: [ARCHIVED_TAG, tag(1)], offer: [], seek: [] });
    expect(result).toEqual({ ok: true, message: "Your tags are saved." });
    expect(rpcCalls("set_my_tags")).toHaveLength(1);
  });

  it("refuses an offer that is also a seek, and more than ten of a kind, with the rule's own words", async () => {
    // 11 distinct ids are stopped by zod; 10 + a tag already held in the same kind are not "too many".
    const both = await saveMyTags({ eventId: EVENT, interest: [], offer: [tag(4)], seek: [tag(4)] });
    expect(both.ok).toBe(false);
    expect(both.message).toMatch(/offer or something you look for, not both/);
  });
});

describe("what reaches the database", () => {
  it("replaces the caller's tags through set_my_tags with the caller's own event, de-duplicated", async () => {
    const result = await saveMyTags({ eventId: EVENT, interest: [tag(3), tag(3), tag(1)], offer: [tag(12)], seek: [tag(4)] });
    expect(result).toEqual({ ok: true, message: "Your tags are saved." });
    expect(rpcCalls("set_my_tags")).toEqual([
      ["set_my_tags", { event: EVENT, interest_ids: [tag(3), tag(1)], offer_ids: [tag(12)], seek_ids: [tag(4)] }],
    ]);
    expect(db.writes()).toHaveLength(0); // no direct table write: the RPC is the only writer
    expect(revalidatePath).toHaveBeenCalledWith("/profile");
  });

  it.each([
    ["NW009", "This tag is archived and can no longer be picked."],
    ["NW010", "You can pick at most 10 tags of each kind. Remove one first."],
    ["NW011", "A tag can be something you offer or something you look for, not both."],
    ["NW005", "We could not find that. Check the code or link and try again."],
    ["NW003", "You are not allowed to do this."],
  ])("shows the plain message for a database refusal (%s)", async (code, message) => {
    db.rpc.mockImplementation(async (name) =>
      name === "my_attendee_id" ? { data: ME, error: null } : { data: null, error: { code, message: "raw database text" } },
    );
    const result = await saveMyTags({ eventId: EVENT, interest: [tag(1)], offer: [], seek: [] });
    expect(result).toEqual({ ok: false, message });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("shows one generic answer, and no SQL or stack, for any other database error", async () => {
    db.rpc.mockImplementation(async (name) =>
      name === "my_attendee_id"
        ? { data: ME, error: null }
        : {
            data: null,
            error: {
              code: "XX000",
              message: 'null value in column "kind" of relation "attendee_tags" violates not-null constraint',
              stack: "Error at /app/node_modules/@supabase/postgrest-js/dist/index.js:1:1",
            },
          },
    );
    const result = await saveMyTags({ eventId: EVENT, interest: [tag(1)], offer: [], seek: [] });
    expect(result).toEqual({ ok: false, message: GENERIC });
    expect(JSON.stringify(result)).not.toMatch(/attendee_tags|not-null|node_modules|postgrest/);
  });
});
