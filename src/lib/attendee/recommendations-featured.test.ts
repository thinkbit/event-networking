// NET-04-5: the attendee's own /recommendations and Saved list use the organizer's weights and show
// the people pinned to their group first.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase } from "@/test/fake-supabase";

let db = fakeSupabase();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));

import { loadRecommendations, loadSaved } from "./recommendations";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const ME = "c0000000-0000-4000-8000-000000000001";
const T = (n: number) => `d1000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const row = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  attendee_id: id, name, company: null, job_title: null, photo_path: null, group_id: null,
  interest_ids: [], offer_ids: [], seek_ids: [], ...extra,
});

function seed(opts: { candidates?: unknown[]; featured?: unknown[]; saved?: unknown[]; weights?: unknown }) {
  db.tables.attendee_directory = { data: { id: ME, name: "Sample Attendee 01", group_id: null }, error: null };
  db.tables.attendee_tags = { data: [{ tag_id: T(3), kind: "interest" }, { tag_id: T(13), kind: "seek" }], error: null };
  db.tables.group_rules = { data: [], error: null };
  db.tables.attendee_groups = { data: [], error: null };
  db.tables.tag_categories = { data: [], error: null };
  db.tables.tags = {
    data: [{ id: T(3), name: "AI", category_id: "x", sort_order: 1 }, { id: T(13), name: "Payments", category_id: "x", sort_order: 2 }],
    error: null,
  };
  db.tables.matchmaking_settings = { data: opts.weights ?? null, error: null };
  db.tables.recommendation_actions = { data: null, error: null, count: 0 };
  db.rpc.mockImplementation(((name: string) => ({
    range: async () => ({
      data: name === "featured_people" ? (opts.featured ?? []) : name === "saved_people" ? (opts.saved ?? []) : (opts.candidates ?? []),
      error: null,
    }),
  })) as never);
}

beforeEach(() => {
  db = fakeSupabase();
});

describe("loadRecommendations: weights", () => {
  const A = row("a", "Sample A", { interest_ids: [T(3)] }); // one shared interest
  const B = row("b", "Sample B", { offer_ids: [T(13)] }); // an offer that meets a seek

  it("ranks with the defaults when the event has no settings (offer-meets-seek 20 beats a shared interest 10)", async () => {
    seed({ candidates: [A, B] });
    const { people } = await loadRecommendations({ eventId: EVENT, attendeeId: ME });
    expect(people.map((p) => [p.name, p.score])).toEqual([["Sample B", 20], ["Sample A", 10]]);
  });

  it("ranks with the weights the organizers set", async () => {
    seed({ candidates: [A, B], weights: { weight_shared_interest: 5, weight_offer_meets_seek: 1, weight_group_pair: 1 } });
    const { people } = await loadRecommendations({ eventId: EVENT, attendeeId: ME });
    expect(people.map((p) => [p.name, p.score])).toEqual([["Sample A", 25], ["Sample B", 5]]);
  });

  it("drops people who only matched through a factor the organizers switched off", async () => {
    seed({ candidates: [A, B], weights: { weight_shared_interest: 0, weight_offer_meets_seek: 4, weight_group_pair: 1 } });
    const { people } = await loadRecommendations({ eventId: EVENT, attendeeId: ME });
    expect(people.map((p) => p.name)).toEqual(["Sample B"]);
  });

  it("reads the weights of this event only, as the attendee (row-level security lets attendees read them)", async () => {
    seed({ candidates: [A] });
    await loadRecommendations({ eventId: EVENT, attendeeId: ME });
    const call = db.calls.find((c) => c.table === "matchmaking_settings")!;
    expect(call.chain).toContain("maybeSingle");
    expect(call.args[call.chain.indexOf("eq")]).toEqual(["event_id", EVENT]);
    expect(db.writes()).toHaveLength(0);
  });

  it("falls back to the defaults for a damaged settings row", async () => {
    seed({ candidates: [A, B], weights: { weight_shared_interest: 99, weight_offer_meets_seek: -4, weight_group_pair: 1 } });
    const { people } = await loadRecommendations({ eventId: EVENT, attendeeId: ME });
    expect(people.map((p) => p.score)).toEqual([20, 10]);
  });

  it("applies the weights to the Saved list", async () => {
    seed({ saved: [A, B], weights: { weight_shared_interest: 5, weight_offer_meets_seek: 1, weight_group_pair: 1 } });
    const { people } = await loadSaved({ eventId: EVENT, attendeeId: ME });
    expect(people.map((p) => [p.name, p.score])).toEqual([["Sample A", 25], ["Sample B", 5]]);
  });

  it("throws a fixed message when the settings cannot be read", async () => {
    seed({ candidates: [A] });
    db.tables.matchmaking_settings = { data: null, error: { code: "XX000", message: "secret" } };
    await expect(loadRecommendations({ eventId: EVENT, attendeeId: ME })).rejects.toThrow("Could not load your recommendations.");
  });
});

describe("loadRecommendations: pinned people", () => {
  const SPONSOR = row("s", "Sample Sponsor", { group_id: "g-sponsor" });

  it("puts a person pinned to the caller's group first, with featured: true, even without a match", async () => {
    seed({ candidates: [row("a", "Sample A", { interest_ids: [T(3)] })], featured: [SPONSOR] });
    const { people } = await loadRecommendations({ eventId: EVENT, attendeeId: ME });
    expect(people.map((p) => [p.name, p.featured ?? false])).toEqual([["Sample Sponsor", true], ["Sample A", false]]);
  });

  it("asks the database for the caller's featured people with the event only (the caller is the session, never an argument)", async () => {
    seed({ candidates: [], featured: [] });
    await loadRecommendations({ eventId: EVENT, attendeeId: ME });
    expect(db.rpc).toHaveBeenCalledWith("featured_people", { p_event: EVENT });
  });

  it("lists nobody twice when a pinned person is also a match", async () => {
    const both = row("s", "Sample Sponsor", { interest_ids: [T(3)], group_id: "g-sponsor" });
    seed({ candidates: [both], featured: [both] });
    const { people } = await loadRecommendations({ eventId: EVENT, attendeeId: ME });
    expect(people).toHaveLength(1);
    expect(people[0].featured).toBe(true);
  });

  it("shows a pinned person to an attendee who has no tags (so 'no tags' is only the empty state when nothing is featured)", async () => {
    seed({ candidates: [], featured: [SPONSOR] });
    db.tables.attendee_tags = { data: [], error: null };
    const data = await loadRecommendations({ eventId: EVENT, attendeeId: ME });
    expect(data.hasNoTags).toBe(true);
    expect(data.people.map((p) => p.name)).toEqual(["Sample Sponsor"]);
  });

  it("does not feature anyone on the Saved list", async () => {
    seed({ saved: [SPONSOR], featured: [SPONSOR] });
    const { people } = await loadSaved({ eventId: EVENT, attendeeId: ME });
    expect(people.some((p) => p.featured)).toBe(false);
  });
});
