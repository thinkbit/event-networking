// NET-04-5: the organizer's loaders. The preview asks the database's preview functions for the chosen
// attendee, ranks with the event's weights and puts pins first; bad input never reaches the database
// and nothing repeats what was typed or what the database said.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase } from "@/test/fake-supabase";

let db = fakeSupabase();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));

import { canEditMatchmaking, likePattern, loadMatchmakingAdmin, loadPreview, searchAttendees } from "./matchmaking";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const ORG = "a0000000-0000-4000-8000-000000000001";
const USER = "b0000000-0000-4000-8000-000000000001";
const ME = "c0000000-0000-4000-8000-000000000006";
const T = (n: number) => `d1000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const BUYER = "f0000000-0000-4000-8000-000000000001";
const SPONSOR = "f0000000-0000-4000-8000-000000000003";

const candidate = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  attendee_id: id, name, company: null, job_title: null, photo_path: null, group_id: null,
  interest_ids: [], offer_ids: [], seek_ids: [], ...extra,
});

/** The database answers each RPC with its own rows; the preview functions get the attendee id. */
function seedPreview(opts: { candidates?: unknown[]; featured?: unknown[]; weights?: unknown; error?: boolean } = {}) {
  db.tables.attendee_directory = { data: { id: ME, name: "Sample Attendee 06", group_id: BUYER }, error: null };
  db.tables.attendee_tags = { data: [{ tag_id: T(1), kind: "interest" }], error: null };
  db.tables.group_rules = { data: [], error: null };
  db.tables.attendee_groups = { data: [{ id: BUYER, name: "Buyer" }, { id: SPONSOR, name: "Sponsor" }], error: null };
  db.tables.tag_categories = { data: [], error: null };
  db.tables.tags = { data: [{ id: T(1), name: "AI", category_id: "x", sort_order: 1 }], error: null };
  db.tables.matchmaking_settings = { data: opts.weights ?? null, error: null };
  db.rpc.mockImplementation(((name: string) => ({
    range: async () =>
      opts.error
        ? { data: null, error: { code: "XX000", message: "secret relation" } }
        : { data: name.endsWith("featured_people") ? (opts.featured ?? []) : (opts.candidates ?? []), error: null },
  })) as never);
}

beforeEach(() => {
  db = fakeSupabase();
});

describe("loadPreview", () => {
  it("rejects a bad id with a fixed message before any query, and never repeats it", async () => {
    const error = await loadPreview({ eventId: EVENT, attendeeId: "x'; drop table networking.attendees; --" }).catch((e: Error) => e);
    expect((error as Error).name).toBe("Error"); // not a ZodError
    expect((error as Error).message).toBe("Could not load this preview.");
    expect((error as Error).message).not.toContain("drop table");
    expect(db.calls).toHaveLength(0);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("calls the two organizer preview functions with the event and the attendee, not the attendee functions", async () => {
    seedPreview();
    await loadPreview({ eventId: EVENT, attendeeId: ME });
    const calls = db.rpc.mock.calls.map(([name, args]) => [name, args]);
    expect(calls).toEqual(
      expect.arrayContaining([
        ["preview_recommendation_candidates", { p_event: EVENT, p_attendee: ME }],
        ["preview_featured_people", { p_event: EVENT, p_attendee: ME }],
      ]),
    );
    const names = calls.map(([name]) => name);
    expect(names).not.toContain("recommendation_candidates");
    expect(names).not.toContain("featured_people");
  });

  it("ranks with the event's weights", async () => {
    // 06 is interested in AI. A shares AI (one interest); with the defaults it scores 10, with weight 5 it scores 25.
    seedPreview({ candidates: [candidate("c1", "Sample A", { interest_ids: [T(1)] })], weights: { weight_shared_interest: 5, weight_offer_meets_seek: 4, weight_group_pair: 1 } });
    const preview = await loadPreview({ eventId: EVENT, attendeeId: ME });
    expect(preview.people.map((p) => p.score)).toEqual([25]);
    expect(preview.weights).toEqual({ sharedInterest: 5, offerMeetsSeek: 4, groupPair: 1 });
  });

  it("uses the defaults when the event has no settings", async () => {
    seedPreview({ candidates: [candidate("c1", "Sample A", { interest_ids: [T(1)] })] });
    const preview = await loadPreview({ eventId: EVENT, attendeeId: ME });
    expect(preview.people.map((p) => p.score)).toEqual([10]);
    expect(preview.weights).toEqual({ sharedInterest: 2, offerMeetsSeek: 4, groupPair: 1 });
  });

  it("puts pinned people first, flagged as featured, with reasons for the matches", async () => {
    seedPreview({
      candidates: [candidate("c1", "Sample A", { interest_ids: [T(1)] })],
      featured: [candidate("s1", "Sample Sponsor", { group_id: SPONSOR })],
    });
    const preview = await loadPreview({ eventId: EVENT, attendeeId: ME });
    expect(preview.people.map((p) => [p.name, p.featured ?? false])).toEqual([["Sample Sponsor", true], ["Sample A", false]]);
    expect(preview.people[1].reasons).toEqual(["You are both interested in AI"]);
    expect(preview.attendee).toEqual({ id: ME, name: "Sample Attendee 06", groupName: "Buyer", hasNoTags: false });
  });

  it("shows nobody a tag they did not share, and no tag ids", async () => {
    seedPreview({ candidates: [candidate("c1", "Sample A", { interest_ids: [T(1)], offer_ids: [T(9)] })] });
    const preview = await loadPreview({ eventId: EVENT, attendeeId: ME });
    expect(JSON.stringify(preview.people)).not.toMatch(/d1000000/);
  });

  it("flags an attendee without tags", async () => {
    seedPreview();
    db.tables.attendee_tags = { data: [], error: null };
    expect((await loadPreview({ eventId: EVENT, attendeeId: ME })).attendee.hasNoTags).toBe(true);
  });

  it("throws a fixed message when the database refuses (not an organizer, or not a joined attendee), without its text", async () => {
    seedPreview({ error: true });
    const error = await loadPreview({ eventId: EVENT, attendeeId: ME }).catch((e: Error) => e);
    expect((error as Error).message).toBe("Could not load your recommendations.");
    expect((error as Error).message).not.toContain("secret");
  });

  it("throws when the previewed attendee cannot be read", async () => {
    seedPreview();
    db.tables.attendee_directory = { data: null, error: null };
    await expect(loadPreview({ eventId: EVENT, attendeeId: ME })).rejects.toThrow();
  });
});

describe("canEditMatchmaking", () => {
  const roles = (list: string[]) => {
    db.tables.events = { data: { org_id: ORG }, error: null };
    db.tables.org_roles = { data: list.map((role) => ({ role })), error: null };
  };

  it("is true for an owner and an admin", async () => {
    roles(["owner"]);
    expect(await canEditMatchmaking(USER, EVENT)).toBe(true);
    roles(["admin"]);
    expect(await canEditMatchmaking(USER, EVENT)).toBe(true);
  });

  it("is false for staff, for no role, and for an event that cannot be read", async () => {
    roles(["staff"]);
    expect(await canEditMatchmaking(USER, EVENT)).toBe(false);
    roles([]);
    expect(await canEditMatchmaking(USER, EVENT)).toBe(false);
    db.tables.events = { data: null, error: null };
    expect(await canEditMatchmaking(USER, EVENT)).toBe(false);
  });
});

describe("loadMatchmakingAdmin", () => {
  function seedAdmin(role: string) {
    db.tables.events = { data: { org_id: ORG }, error: null };
    db.tables.org_roles = { data: [{ role }], error: null };
    db.tables.matchmaking_settings = { data: { weight_shared_interest: 0, weight_offer_meets_seek: 5, weight_group_pair: 1 }, error: null };
    db.tables.matchmaking_pins = { data: [{ id: "p1", attendee_id: "c10", to_group_id: BUYER }], error: null };
    db.tables.attendee_groups = { data: [{ id: BUYER, name: "Buyer" }, { id: SPONSOR, name: "Sponsor" }], error: null };
    db.tables.attendee_directory = {
      data: [
        { id: "c10", name: "Sample Attendee 10", company: "Sample Telco Sponsor", group_id: SPONSOR },
        { id: "c01", name: "Sample Attendee 01", company: null, group_id: null },
      ],
      error: null,
    };
  }

  it("returns weights, pins with names, groups and people; owners and admins can edit, staff cannot", async () => {
    seedAdmin("owner");
    const data = await loadMatchmakingAdmin({ eventId: EVENT, userId: USER });
    expect(data.canEdit).toBe(true);
    expect(data.weights).toEqual({ sharedInterest: 0, offerMeetsSeek: 5, groupPair: 1 });
    expect(data.pins).toEqual([{ id: "p1", attendeeId: "c10", attendeeName: "Sample Attendee 10", groupId: BUYER, groupName: "Buyer" }]);
    expect(data.people.map((p) => [p.name, p.groupName])).toEqual([["Sample Attendee 10", "Sponsor"], ["Sample Attendee 01", null]]);
    expect(data.peopleTruncated).toBe(false);

    seedAdmin("staff");
    expect((await loadMatchmakingAdmin({ eventId: EVENT, userId: USER })).canEdit).toBe(false);
  });

  it("reads people from the directory view, never the attendees table, and never selects an email or badge code", async () => {
    seedAdmin("owner");
    await loadMatchmakingAdmin({ eventId: EVENT, userId: USER });
    expect(db.calls.map((c) => c.table)).not.toContain("attendees");
    const selected = JSON.stringify(db.calls.flatMap((c) => c.args.filter((_, i) => c.chain[i] === "select")));
    expect(selected).not.toMatch(/email|badge_code|user_id/);
  });

  it("marks a long attendee list as truncated", async () => {
    seedAdmin("owner");
    db.tables.attendee_directory = { data: Array.from({ length: 501 }, (_, i) => ({ id: `c${i}`, name: `Sample ${i}`, company: null, group_id: null })), error: null };
    const data = await loadMatchmakingAdmin({ eventId: EVENT, userId: USER });
    expect(data.people).toHaveLength(500);
    expect(data.peopleTruncated).toBe(true);
  });

  it("throws a fixed message when a read fails", async () => {
    seedAdmin("owner");
    db.tables.matchmaking_pins = { data: null, error: { code: "XX000", message: "secret" } };
    const error = await loadMatchmakingAdmin({ eventId: EVENT, userId: USER }).catch((e: Error) => e);
    expect((error as Error).message).toBe("Could not load the matchmaking settings.");
  });
});

describe("searchAttendees and likePattern", () => {
  it("escapes the characters LIKE treats as wildcards", () => {
    expect(likePattern("abc")).toBe("%abc%");
    expect(likePattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });

  it("searches the directory by name, at most 20, trimming and capping the term", async () => {
    db.tables.attendee_directory = { data: [{ id: "c1", name: "Sample Attendee 01", company: null }], error: null };
    const result = await searchAttendees({ eventId: EVENT, term: `  ${"a".repeat(300)}  ` });
    expect(result).toHaveLength(1);
    const [call] = db.calls;
    expect(call.table).toBe("attendee_directory");
    const pattern = call.args[call.chain.indexOf("ilike")][1] as string;
    expect(pattern).toBe(`%${"a".repeat(100)}%`);
    expect(call.args[call.chain.indexOf("limit")]).toEqual([20]);
  });

  it("lists the first people when there is no search term", async () => {
    db.tables.attendee_directory = { data: [], error: null };
    await searchAttendees({ eventId: EVENT, term: "   " });
    expect(db.calls[0].chain).not.toContain("ilike");
  });

  it("throws a fixed message when the read fails", async () => {
    db.tables.attendee_directory = { data: null, error: { code: "XX000", message: "secret" } };
    await expect(searchAttendees({ eventId: EVENT, term: "a" })).rejects.toThrow("Could not load the matchmaking settings.");
  });
});
