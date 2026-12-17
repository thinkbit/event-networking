// NET-04-5: weighting and pinning. The organizer's weights change who ranks first (or who is shown at
// all), and pinned people come first with a Featured flag, once, within the top 20.
import { describe, expect, it } from "vitest";

import type { GroupRule, MatchAttendee } from "./matching";
import { scoreMatch } from "./matching";
import { DEFAULT_ORGANIZER_WEIGHTS, weightsToPoints, type OrganizerWeights } from "./matchmaking-settings";
import { buildFeaturedList, buildRecommendations, buildRecommendationsWithFeatured, buildSavedList, type CandidateRow } from "./recommendations";

const BUYER = "g-buyer";
const SELLER = "g-seller";
const SPONSOR = "g-sponsor";
const NO_RULES: GroupRule[] = [];
const RULES: GroupRule[] = [
  { fromGroupId: BUYER, toGroupId: SELLER },
  { fromGroupId: SELLER, toGroupId: BUYER },
  { fromGroupId: BUYER, toGroupId: SPONSOR },
  { fromGroupId: SPONSOR, toGroupId: BUYER },
];
const NAMES: Record<string, string> = { ai: "AI", pay: "Payments", cloud: "Cloud hosting", iot: "IoT" };
const tagName = (id: string) => NAMES[id];

const me = (tags: Partial<MatchAttendee["tags"]>, groupId: string | null = BUYER): MatchAttendee => ({
  id: "me",
  name: "Sample Attendee 01",
  groupId,
  tags: { interest: [], offer: [], seek: [], ...tags },
});

const row = (id: string, tags: Partial<Record<"interest_ids" | "offer_ids" | "seek_ids", string[]>> = {}, groupId: string | null = SELLER): CandidateRow => ({
  attendee_id: id,
  name: `Sample ${id}`,
  company: null,
  job_title: null,
  photo_path: null,
  group_id: groupId,
  interest_ids: [],
  offer_ids: [],
  seek_ids: [],
  ...tags,
});

const points = (w: Partial<OrganizerWeights>) => weightsToPoints({ ...DEFAULT_ORGANIZER_WEIGHTS, ...w });
const ids = (people: { id: string }[]) => people.map((p) => p.id);

describe("weights change the ranking", () => {
  // A: two shared interests. B: one offer that meets a seek.
  const viewer = me({ interest: ["ai", "iot"], seek: ["pay"] });
  const rows = [row("A", { interest_ids: ["ai", "iot"] }), row("B", { offer_ids: ["pay"] })];

  it("with the defaults an offer that meets a seek (20) beats two shared interests (20): equal, so by name", () => {
    expect(ids(buildRecommendations(viewer, rows, NO_RULES, tagName))).toEqual(["A", "B"]);
    expect(buildRecommendations(viewer, rows, NO_RULES, tagName).map((p) => p.score)).toEqual([20, 20]);
  });

  it("a higher weight for offer-meets-seek puts B first", () => {
    const list = buildRecommendations(viewer, rows, NO_RULES, tagName, { weights: points({ offerMeetsSeek: 5 }) });
    expect(ids(list)).toEqual(["B", "A"]);
    expect(list.map((p) => p.score)).toEqual([25, 20]);
  });

  it("a higher weight for shared interests puts A first", () => {
    const list = buildRecommendations(viewer, rows, NO_RULES, tagName, { weights: points({ sharedInterest: 5, offerMeetsSeek: 1 }) });
    expect(ids(list)).toEqual(["A", "B"]);
    expect(list.map((p) => p.score)).toEqual([50, 5]);
  });

  it("scores with the weights exactly: points = weight x 5 per tag", () => {
    const a = scoreMatch(viewer, { id: "A", groupId: SELLER, tags: { interest: ["ai", "iot"], offer: [], seek: [] } }, NO_RULES, points({ sharedInterest: 3 }));
    expect(a.score).toBe(2 * 3 * 5);
  });

  it("a weight of 0 switches a factor off: someone who only matched through it is not recommended", () => {
    const list = buildRecommendations(viewer, rows, NO_RULES, tagName, { weights: points({ offerMeetsSeek: 0 }) });
    expect(ids(list)).toEqual(["A"]);
  });

  it("all weights 0 recommends nobody", () => {
    expect(buildRecommendations(viewer, rows, RULES, tagName, { weights: points({ sharedInterest: 0, offerMeetsSeek: 0, groupPair: 0 }) })).toEqual([]);
  });

  it("the group pair weight only adds to a real match, and 0 removes the bonus", () => {
    const shared = [row("A", { interest_ids: ["ai"] })];
    expect(buildRecommendations(viewer, shared, RULES, tagName)[0].score).toBe(10 + 5);
    expect(buildRecommendations(viewer, shared, RULES, tagName, { weights: points({ groupPair: 5 }) })[0].score).toBe(10 + 25);
    const noBonus = buildRecommendations(viewer, shared, RULES, tagName, { weights: points({ groupPair: 0 }) })[0];
    expect(noBonus.score).toBe(10);
    // A factor that counts for nothing is not given as a reason either.
    expect(noBonus.reasons).not.toContain("Your attendee groups are meant to meet");
  });

  it("a group pair weight alone never makes a pair with nothing in common a match", () => {
    expect(buildRecommendations(viewer, [row("Z")], RULES, tagName, { weights: points({ groupPair: 5 }) })).toEqual([]);
  });

  it("applies to the Saved list too, which keeps people whose score drops to 0", () => {
    const saved = buildSavedList(viewer, rows, NO_RULES, tagName, points({ offerMeetsSeek: 5 }));
    expect(ids(saved)).toEqual(["B", "A"]);
    const off = buildSavedList(viewer, rows, NO_RULES, tagName, points({ offerMeetsSeek: 0 }));
    expect(off.map((p) => [p.id, p.score])).toEqual([["A", 20], ["B", 0]]);
  });
});

describe("pinned people", () => {
  const viewer = me({ interest: ["ai"] });
  const matches = [row("M1", { interest_ids: ["ai"] }), row("M2", { interest_ids: ["ai"] })];
  const sponsor = row("S1", { offer_ids: ["cloud"] }, SPONSOR); // matches nothing of the viewer

  it("come first, with featured: true, before better-scoring matches", () => {
    const list = buildRecommendationsWithFeatured(viewer, matches, [sponsor], RULES, tagName);
    expect(ids(list)).toEqual(["S1", "M1", "M2"]);
    expect(list.map((p) => p.featured ?? false)).toEqual([true, false, false]);
  });

  it("are shown even when they share nothing with the viewer (a pin is the organizer's choice), with no reasons", () => {
    const [featured] = buildRecommendationsWithFeatured(viewer, [], [sponsor], RULES, tagName);
    expect(featured).toMatchObject({ id: "S1", featured: true, score: 0, reasons: [] });
  });

  it("keep their reasons when they do match", () => {
    const matchingSponsor = row("S2", { interest_ids: ["ai"] }, SPONSOR);
    const [featured] = buildRecommendationsWithFeatured(viewer, [], [matchingSponsor], RULES, tagName);
    expect(featured.featured).toBe(true);
    expect(featured.reasons).toContain("You are both interested in AI");
  });

  it("are listed once when they are also a candidate (as featured, not as a second card)", () => {
    const both = row("S1", { interest_ids: ["ai"] }, SPONSOR);
    const list = buildRecommendationsWithFeatured(viewer, [both, ...matches], [both], RULES, tagName);
    expect(ids(list)).toEqual(["S1", "M1", "M2"]);
    expect(list.filter((p) => p.id === "S1")).toHaveLength(1);
  });

  it("are ordered by score, then name, among themselves", () => {
    const f = [row("F-low", { offer_ids: ["cloud"] }, SPONSOR), row("F-high", { interest_ids: ["ai"] }, SPONSOR), row("A-low", { offer_ids: ["iot"] }, SPONSOR)];
    expect(ids(buildFeaturedList(viewer, f, RULES, tagName))).toEqual(["F-high", "A-low", "F-low"]);
  });

  it("count towards the top 20: featured first, the matches fill what is left", () => {
    const many = Array.from({ length: 30 }, (_, i) => row(`M${String(i).padStart(2, "0")}`, { interest_ids: ["ai"] }));
    const pins = [row("P1", {}, SPONSOR), row("P2", {}, SPONSOR)];
    const list = buildRecommendationsWithFeatured(viewer, many, pins, RULES, tagName);
    expect(list).toHaveLength(20);
    expect(ids(list).slice(0, 2)).toEqual(["P1", "P2"]);
    expect(list.filter((p) => p.featured)).toHaveLength(2);
    expect(ids(list)[2]).toBe("M00");
  });

  it("never push the list past a smaller limit, even when there are more pins than room", () => {
    const pins = Array.from({ length: 5 }, (_, i) => row(`P${i}`, {}, SPONSOR));
    expect(buildRecommendationsWithFeatured(viewer, matches, pins, RULES, tagName, { limit: 3 }).map((p) => p.id)).toEqual(["P0", "P1", "P2"]);
  });

  it("leave the matches exactly as they were when nobody is pinned", () => {
    expect(buildRecommendationsWithFeatured(viewer, matches, [], RULES, tagName)).toEqual(buildRecommendations(viewer, matches, RULES, tagName));
  });

  it("are not featured to themselves", () => {
    const self = row("me", {}, SPONSOR);
    expect(buildFeaturedList(viewer, [self], RULES, tagName)).toEqual([]);
  });

  it("are ranked with the organizer's weights too (the matches below them)", () => {
    const list = buildRecommendationsWithFeatured(viewer, matches, [sponsor], RULES, tagName, { weights: points({ sharedInterest: 0 }) });
    expect(ids(list)).toEqual(["S1"]); // the matches only shared an interest, which now counts for nothing
  });

  it("show only names of tags, never ids, in their reasons", () => {
    const list = buildRecommendationsWithFeatured(viewer, [], [row("S2", { interest_ids: ["ai", "unknown-tag"] }, SPONSOR)], RULES, tagName);
    expect(JSON.stringify(list)).not.toContain("unknown-tag");
  });
});
