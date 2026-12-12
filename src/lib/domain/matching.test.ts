import { describe, expect, it } from "vitest";

import {
  canMeet,
  DEFAULT_MATCH_WEIGHTS,
  describeReason,
  isGroupPairAllowed,
  matchScore,
  rankRecommendations,
  scoreMatch,
  type GroupRule,
  type MatchAttendee,
} from "./matching";

const BUYER = "group-buyer";
const SELLER = "group-seller";
const SPONSOR = "group-sponsor";

const RULES: GroupRule[] = [
  { fromGroupId: BUYER, toGroupId: SELLER },
  { fromGroupId: SELLER, toGroupId: BUYER },
  { fromGroupId: SPONSOR, toGroupId: BUYER },
];

function attendee(
  id: string,
  groupId: string | null,
  tags: Partial<MatchAttendee["tags"]> = {},
  name?: string,
): MatchAttendee {
  return { id, groupId, name, tags: { interest: [], offer: [], seek: [], ...tags } };
}

describe("isGroupPairAllowed", () => {
  it("allows every pair when the event has no rules", () => {
    expect(isGroupPairAllowed(BUYER, BUYER, [])).toBe(true);
    expect(isGroupPairAllowed(null, null, [])).toBe(true);
  });

  it("is directional once rules exist", () => {
    expect(isGroupPairAllowed(SPONSOR, BUYER, RULES)).toBe(true);
    expect(isGroupPairAllowed(BUYER, SPONSOR, RULES)).toBe(false);
    expect(isGroupPairAllowed(BUYER, BUYER, RULES)).toBe(false);
  });

  it("rejects attendees without a group once rules exist", () => {
    expect(isGroupPairAllowed(null, SELLER, RULES)).toBe(false);
    expect(isGroupPairAllowed(BUYER, null, RULES)).toBe(false);
  });
});

describe("canMeet", () => {
  it("is true when either direction is allowed", () => {
    expect(canMeet(attendee("a", BUYER), attendee("b", SPONSOR), RULES)).toBe(true);
    expect(canMeet(attendee("a", SPONSOR), attendee("b", SELLER), RULES)).toBe(false);
  });
});

describe("scoreMatch", () => {
  it("scores shared interests", () => {
    const a = attendee("a", null, { interest: ["fintech", "ai"] });
    const b = attendee("b", null, { interest: ["ai", "fintech", "cloud"] });
    const result = scoreMatch(a, b, []);
    expect(result.score).toBe(2 * DEFAULT_MATCH_WEIGHTS.sharedInterest);
    expect(result.reasons).toEqual([{ kind: "shared_interest", tagIds: ["ai", "fintech"] }]);
  });

  it("scores offer meeting seek in both directions", () => {
    const a = attendee("a", null, { offer: ["payments"], seek: ["logistics"] });
    const b = attendee("b", null, { offer: ["logistics"], seek: ["payments"] });
    const result = scoreMatch(a, b, []);
    expect(result.score).toBe(2 * DEFAULT_MATCH_WEIGHTS.offerMeetsSeek);
    expect(result.reasons).toEqual([
      { kind: "a_offers_b_seeks", tagIds: ["payments"] },
      { kind: "b_offers_a_seeks", tagIds: ["logistics"] },
    ]);
  });

  it("does not count offer-offer or seek-seek as a complement", () => {
    const a = attendee("a", null, { offer: ["cloud"], seek: ["ai"] });
    const b = attendee("b", null, { offer: ["cloud"], seek: ["ai"] });
    expect(scoreMatch(a, b, [])).toEqual({ score: 0, reasons: [] });
  });

  it("adds the group bonus only for real matches in events with rules", () => {
    const a = attendee("a", BUYER, { interest: ["ai"] });
    const b = attendee("b", SELLER, { interest: ["ai"] });
    const result = scoreMatch(a, b, RULES);
    expect(result.score).toBe(DEFAULT_MATCH_WEIGHTS.sharedInterest + DEFAULT_MATCH_WEIGHTS.groupPair);
    expect(result.reasons.at(-1)).toEqual({ kind: "group_pair" });

    const nothingInCommon = scoreMatch(attendee("c", BUYER), attendee("d", SELLER), RULES);
    expect(nothingInCommon).toEqual({ score: 0, reasons: [] });
  });

  it("returns 0 when group rules forbid both directions", () => {
    const a = attendee("a", SELLER, { interest: ["ai"], offer: ["payments"] });
    const b = attendee("b", SPONSOR, { interest: ["ai"], seek: ["payments"] });
    expect(scoreMatch(a, b, RULES)).toEqual({ score: 0, reasons: [] });
  });

  it("returns 0 for the same attendee", () => {
    const a = attendee("a", null, { interest: ["ai"] });
    expect(scoreMatch(a, a, []).score).toBe(0);
  });

  it("is symmetric in score and swaps the offer/seek reasons", () => {
    const a = attendee("a", BUYER, { interest: ["ai", "cloud"], offer: ["data"], seek: ["payments"] });
    const b = attendee("b", SELLER, { interest: ["cloud"], offer: ["payments"], seek: ["data", "ai"] });
    const ab = scoreMatch(a, b, RULES);
    const ba = scoreMatch(b, a, RULES);
    expect(ab.score).toBe(ba.score);
    expect(ab.reasons).toContainEqual({ kind: "a_offers_b_seeks", tagIds: ["data"] });
    expect(ba.reasons).toContainEqual({ kind: "b_offers_a_seeks", tagIds: ["data"] });
  });

  it("is deterministic with duplicate and unordered tags", () => {
    const a = attendee("a", null, { interest: ["z", "a", "a"] });
    const b = attendee("b", null, { interest: ["a", "z"] });
    expect(scoreMatch(a, b, [])).toEqual(scoreMatch(a, b, []));
    expect(scoreMatch(a, b, []).reasons[0]).toEqual({ kind: "shared_interest", tagIds: ["a", "z"] });
  });

  it("accepts custom weights", () => {
    const a = attendee("a", null, { interest: ["ai"], offer: ["x"] });
    const b = attendee("b", null, { interest: ["ai"], seek: ["x"] });
    expect(scoreMatch(a, b, [], { sharedInterest: 1, offerMeetsSeek: 100 }).score).toBe(101);
  });
});

describe("scoreMatch: factors one by one", () => {
  it("scores nothing when two attendees have no tags at all", () => {
    expect(scoreMatch(attendee("a", null), attendee("b", null))).toEqual({ score: 0, reasons: [] });
  });

  it("scores nothing when only one attendee has tags", () => {
    const tagged = attendee("a", null, { interest: ["ai"], offer: ["cloud"], seek: ["payments"] });
    const empty = attendee("b", null);
    expect(scoreMatch(tagged, empty)).toEqual({ score: 0, reasons: [] });
    expect(scoreMatch(empty, tagged)).toEqual({ score: 0, reasons: [] });
  });

  it("works with two arguments: no group rules means every pair may meet", () => {
    const a = attendee("a", "x", { interest: ["ai"] });
    const b = attendee("b", null, { interest: ["ai"] });
    expect(scoreMatch(a, b)).toEqual({
      score: DEFAULT_MATCH_WEIGHTS.sharedInterest,
      reasons: [{ kind: "shared_interest", tagIds: ["ai"] }],
    });
  });

  it("factor: what A offers that B seeks (only)", () => {
    const a = attendee("a", null, { offer: ["cloud"] });
    const b = attendee("b", null, { seek: ["cloud"] });
    expect(scoreMatch(a, b)).toEqual({
      score: DEFAULT_MATCH_WEIGHTS.offerMeetsSeek,
      reasons: [{ kind: "a_offers_b_seeks", tagIds: ["cloud"] }],
    });
  });

  it("factor: what B offers that A seeks (only)", () => {
    const a = attendee("a", null, { seek: ["cloud"] });
    const b = attendee("b", null, { offer: ["cloud"] });
    expect(scoreMatch(a, b)).toEqual({
      score: DEFAULT_MATCH_WEIGHTS.offerMeetsSeek,
      reasons: [{ kind: "b_offers_a_seeks", tagIds: ["cloud"] }],
    });
  });

  it("factor: an interest is not an offer or a seek", () => {
    const a = attendee("a", null, { interest: ["cloud"] });
    const b = attendee("b", null, { offer: ["cloud"], seek: ["cloud"] });
    expect(scoreMatch(a, b)).toEqual({ score: 0, reasons: [] });
  });

  it("factor: groups that may meet add a group_pair reason, in either direction", () => {
    const sponsor = attendee("a", SPONSOR, { interest: ["ai"] });
    const buyer = attendee("b", BUYER, { interest: ["ai"] });
    const sponsorFirst = scoreMatch(sponsor, buyer, RULES);
    const buyerFirst = scoreMatch(buyer, sponsor, RULES);
    expect(sponsorFirst.reasons).toContainEqual({ kind: "group_pair" });
    expect(buyerFirst.reasons).toContainEqual({ kind: "group_pair" });
    expect(buyerFirst.score).toBe(sponsorFirst.score);
  });

  it("factor: groups that may not meet give 0 even with every other factor present", () => {
    const a = attendee("a", SELLER, { interest: ["ai"], offer: ["x"], seek: ["y"] });
    const b = attendee("b", SPONSOR, { interest: ["ai"], offer: ["y"], seek: ["x"] });
    expect(scoreMatch(a, b, RULES)).toEqual({ score: 0, reasons: [] });
    expect(scoreMatch(b, a, RULES)).toEqual({ score: 0, reasons: [] });
  });

  it("adds up all three factors", () => {
    const a = attendee("a", BUYER, { interest: ["ai"], offer: ["data"], seek: ["payments"] });
    const b = attendee("b", SELLER, { interest: ["ai"], offer: ["payments"], seek: ["data"] });
    const { score, reasons } = scoreMatch(a, b, RULES);
    const w = DEFAULT_MATCH_WEIGHTS;
    expect(score).toBe(w.sharedInterest + 2 * w.offerMeetsSeek + w.groupPair);
    expect(reasons.map((r) => r.kind)).toEqual(["shared_interest", "a_offers_b_seeks", "b_offers_a_seeks", "group_pair"]);
  });

  it("keeps matchScore as an alias", () => {
    expect(matchScore).toBe(scoreMatch);
  });
});

describe("rankRecommendations", () => {
  const me = attendee("me", BUYER, { interest: ["ai"], seek: ["payments"] });
  const strong = attendee("strong", SELLER, { interest: ["ai"], offer: ["payments"] });
  const weak = attendee("weak", SELLER, { interest: ["ai"] });
  const tieB = attendee("tie-b", SELLER, { interest: ["ai"] });
  const forbidden = attendee("forbidden", BUYER, { interest: ["ai"] });
  const none = attendee("none", SELLER);

  it("orders by score, then id, and drops zero scores and self", () => {
    const ranked = rankRecommendations(me, [none, weak, forbidden, tieB, strong, me], RULES);
    expect(ranked.map((r) => r.attendee.id)).toEqual(["strong", "tie-b", "weak"]);
  });

  it("orders equal scores by name, ignoring case, so the list never reshuffles", () => {
    const me2 = attendee("me", null, { interest: ["ai"] });
    // Ids are in the opposite order of the names, so an id-ordered list would fail.
    const zed = attendee("1", null, { interest: ["ai"] }, "Zed Sample");
    const amy = attendee("3", null, { interest: ["ai"] }, "amy Sample");
    const bob = attendee("2", null, { interest: ["ai"] }, "Bob Sample");
    const expected = ["3", "2", "1"];
    for (const order of [[zed, amy, bob], [bob, zed, amy], [amy, bob, zed]]) {
      expect(rankRecommendations(me2, order, []).map((r) => r.attendee.id)).toEqual(expected);
    }
  });

  it("falls back to the id when names are equal", () => {
    const me2 = attendee("me", null, { interest: ["ai"] });
    const x = attendee("b", null, { interest: ["ai"] }, "Same Name");
    const y = attendee("a", null, { interest: ["ai"] }, "Same Name");
    expect(rankRecommendations(me2, [x, y], []).map((r) => r.attendee.id)).toEqual(["a", "b"]);
  });

  it("ranks a higher score before a name that sorts earlier", () => {
    const me2 = attendee("me", null, { interest: ["ai"], seek: ["cloud"] });
    const aardvark = attendee("1", null, { interest: ["ai"] }, "Aardvark");
    const zulu = attendee("2", null, { offer: ["cloud"] }, "Zulu");
    expect(rankRecommendations(me2, [aardvark, zulu], []).map((r) => r.attendee.id)).toEqual(["2", "1"]);
  });

  it("returns nothing for an attendee without tags", () => {
    const lonely = attendee("me", null);
    expect(rankRecommendations(lonely, [weak, strong, tieB], RULES)).toEqual([]);
  });

  it("honours excludeIds and limit", () => {
    const ranked = rankRecommendations(me, [weak, strong, tieB], RULES, { excludeIds: ["strong"], limit: 1 });
    expect(ranked.map((r) => r.attendee.id)).toEqual(["tie-b"]);
  });
});

describe("describeReason", () => {
  const names: Record<string, string> = { ai: "AI", pay: "Payments" };
  const name = (id: string) => names[id] ?? id;

  it("renders each reason kind in plain words", () => {
    expect(describeReason({ kind: "shared_interest", tagIds: ["ai"] }, name)).toBe("You are both interested in AI");
    expect(describeReason({ kind: "b_offers_a_seeks", tagIds: ["pay"] }, name)).toBe(
      "Offers Payments, which you look for",
    );
    expect(describeReason({ kind: "a_offers_b_seeks", tagIds: ["pay"] }, name)).toBe(
      "Looks for Payments, which you offer",
    );
    expect(describeReason({ kind: "group_pair" }, name)).toBe("Your attendee groups are meant to meet");
  });

  it("lists several tags with commas and 'and'", () => {
    expect(describeReason({ kind: "shared_interest", tagIds: ["ai", "pay"] }, name)).toBe(
      "You are both interested in AI and Payments",
    );
    expect(describeReason({ kind: "b_offers_a_seeks", tagIds: ["ai", "pay", "x"] }, name)).toBe(
      "Offers AI, Payments and x, which you look for",
    );
  });
});
