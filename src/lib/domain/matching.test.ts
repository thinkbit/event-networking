import { describe, expect, it } from "vitest";

import {
  canMeet,
  DEFAULT_MATCH_WEIGHTS,
  describeReason,
  isGroupPairAllowed,
  matchScore,
  rankRecommendations,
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
): MatchAttendee {
  return { id, groupId, tags: { interest: [], offer: [], seek: [], ...tags } };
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

describe("matchScore", () => {
  it("scores shared interests", () => {
    const a = attendee("a", null, { interest: ["fintech", "ai"] });
    const b = attendee("b", null, { interest: ["ai", "fintech", "cloud"] });
    const result = matchScore(a, b, []);
    expect(result.score).toBe(2 * DEFAULT_MATCH_WEIGHTS.sharedInterest);
    expect(result.reasons).toEqual([{ kind: "shared_interest", tagIds: ["ai", "fintech"] }]);
  });

  it("scores offer meeting seek in both directions", () => {
    const a = attendee("a", null, { offer: ["payments"], seek: ["logistics"] });
    const b = attendee("b", null, { offer: ["logistics"], seek: ["payments"] });
    const result = matchScore(a, b, []);
    expect(result.score).toBe(2 * DEFAULT_MATCH_WEIGHTS.offerMeetsSeek);
    expect(result.reasons).toEqual([
      { kind: "a_offers_b_seeks", tagIds: ["payments"] },
      { kind: "b_offers_a_seeks", tagIds: ["logistics"] },
    ]);
  });

  it("does not count offer-offer or seek-seek as a complement", () => {
    const a = attendee("a", null, { offer: ["cloud"], seek: ["ai"] });
    const b = attendee("b", null, { offer: ["cloud"], seek: ["ai"] });
    expect(matchScore(a, b, [])).toEqual({ score: 0, reasons: [] });
  });

  it("adds the group bonus only for real matches in events with rules", () => {
    const a = attendee("a", BUYER, { interest: ["ai"] });
    const b = attendee("b", SELLER, { interest: ["ai"] });
    const result = matchScore(a, b, RULES);
    expect(result.score).toBe(DEFAULT_MATCH_WEIGHTS.sharedInterest + DEFAULT_MATCH_WEIGHTS.groupPair);
    expect(result.reasons.at(-1)).toEqual({ kind: "group_pair" });

    const nothingInCommon = matchScore(attendee("c", BUYER), attendee("d", SELLER), RULES);
    expect(nothingInCommon).toEqual({ score: 0, reasons: [] });
  });

  it("returns 0 when group rules forbid both directions", () => {
    const a = attendee("a", SELLER, { interest: ["ai"], offer: ["payments"] });
    const b = attendee("b", SPONSOR, { interest: ["ai"], seek: ["payments"] });
    expect(matchScore(a, b, RULES)).toEqual({ score: 0, reasons: [] });
  });

  it("returns 0 for the same attendee", () => {
    const a = attendee("a", null, { interest: ["ai"] });
    expect(matchScore(a, a, []).score).toBe(0);
  });

  it("is symmetric in score and swaps the offer/seek reasons", () => {
    const a = attendee("a", BUYER, { interest: ["ai", "cloud"], offer: ["data"], seek: ["payments"] });
    const b = attendee("b", SELLER, { interest: ["cloud"], offer: ["payments"], seek: ["data", "ai"] });
    const ab = matchScore(a, b, RULES);
    const ba = matchScore(b, a, RULES);
    expect(ab.score).toBe(ba.score);
    expect(ab.reasons).toContainEqual({ kind: "a_offers_b_seeks", tagIds: ["data"] });
    expect(ba.reasons).toContainEqual({ kind: "b_offers_a_seeks", tagIds: ["data"] });
  });

  it("is deterministic with duplicate and unordered tags", () => {
    const a = attendee("a", null, { interest: ["z", "a", "a"] });
    const b = attendee("b", null, { interest: ["a", "z"] });
    expect(matchScore(a, b, [])).toEqual(matchScore(a, b, []));
    expect(matchScore(a, b, []).reasons[0]).toEqual({ kind: "shared_interest", tagIds: ["a", "z"] });
  });

  it("accepts custom weights", () => {
    const a = attendee("a", null, { interest: ["ai"], offer: ["x"] });
    const b = attendee("b", null, { interest: ["ai"], seek: ["x"] });
    expect(matchScore(a, b, [], { sharedInterest: 1, offerMeetsSeek: 100 }).score).toBe(101);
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

  it("honours excludeIds and limit", () => {
    const ranked = rankRecommendations(me, [weak, strong, tieB], RULES, { excludeIds: ["strong"], limit: 1 });
    expect(ranked.map((r) => r.attendee.id)).toEqual(["tie-b"]);
  });
});

describe("describeReason", () => {
  const names: Record<string, string> = { ai: "AI", pay: "Payments" };
  const name = (id: string) => names[id] ?? id;

  it("renders each reason kind", () => {
    expect(describeReason({ kind: "shared_interest", tagIds: ["ai"] }, name)).toBe("You are both interested in AI");
    expect(describeReason({ kind: "a_offers_b_seeks", tagIds: ["pay"] }, name)).toContain("You offer");
    expect(describeReason({ kind: "b_offers_a_seeks", tagIds: ["pay"] }, name)).toContain("They offer");
    expect(describeReason({ kind: "group_pair" }, name)).toContain("groups");
  });
});
