// NET-04-3: edge cases of scoreMatch / rankRecommendations that stage 1 left open: no overlap,
// everything overlapping, an offer nobody seeks, archived tags, and a 500-person event.
import { describe, expect, it } from "vitest";

import { DEFAULT_MATCH_WEIGHTS as W, rankRecommendations, scoreMatch, type GroupRule, type MatchAttendee } from "./matching";
import { buildRecommendations, type CandidateRow } from "./recommendations";

function person(id: string, tags: Partial<MatchAttendee["tags"]> = {}, name = id, groupId: string | null = null): MatchAttendee {
  return { id, name, groupId, tags: { interest: [], offer: [], seek: [], ...tags } };
}

describe("scoreMatch: no overlap", () => {
  it("scores 0 with no reasons when every tag differs", () => {
    const a = person("a", { interest: ["i1"], offer: ["o1"], seek: ["s1"] });
    const b = person("b", { interest: ["i2"], offer: ["o2"], seek: ["s2"] });
    expect(scoreMatch(a, b)).toEqual({ score: 0, reasons: [] });
    expect(scoreMatch(b, a)).toEqual({ score: 0, reasons: [] });
  });

  it("scores 0 when the same tag sits in kinds that never pair up (interest vs offer, interest vs seek)", () => {
    const a = person("a", { interest: ["x"] });
    expect(scoreMatch(a, person("b", { offer: ["x"] }))).toEqual({ score: 0, reasons: [] });
    expect(scoreMatch(a, person("c", { seek: ["x"] }))).toEqual({ score: 0, reasons: [] });
  });
});

describe("scoreMatch: all overlap", () => {
  const rules: GroupRule[] = [{ fromGroupId: "buyer", toGroupId: "seller" }];

  it("adds every factor: shared interests, both offer/seek directions and the group pair", () => {
    const a = person("a", { interest: ["i1", "i2"], offer: ["o1"], seek: ["s1"] }, "a", "buyer");
    const b = person("b", { interest: ["i1", "i2"], offer: ["s1"], seek: ["o1"] }, "b", "seller");
    const { score, reasons } = scoreMatch(a, b, rules);
    expect(score).toBe(2 * W.sharedInterest + 2 * W.offerMeetsSeek + W.groupPair);
    expect(reasons).toEqual([
      { kind: "shared_interest", tagIds: ["i1", "i2"] },
      { kind: "a_offers_b_seeks", tagIds: ["o1"] },
      { kind: "b_offers_a_seeks", tagIds: ["s1"] },
      { kind: "group_pair" },
    ]);
  });

  it("is the same in both directions, with the offer/seek reasons swapped", () => {
    const a = person("a", { interest: ["i1"], offer: ["o1"], seek: ["s1"] }, "a", "buyer");
    const b = person("b", { interest: ["i1"], offer: ["s1"], seek: ["o1"] }, "b", "seller");
    const ab = scoreMatch(a, b, rules);
    const ba = scoreMatch(b, a, rules);
    expect(ba.score).toBe(ab.score);
    expect(ba.reasons).toContainEqual({ kind: "a_offers_b_seeks", tagIds: ["s1"] });
    expect(ba.reasons).toContainEqual({ kind: "b_offers_a_seeks", tagIds: ["o1"] });
  });

  it("scores one tag that is both an interest and an offer for both factors", () => {
    const a = person("a", { interest: ["x"], offer: ["x"] });
    const b = person("b", { interest: ["x"], seek: ["x"] });
    expect(scoreMatch(a, b).score).toBe(W.sharedInterest + W.offerMeetsSeek);
  });

  it("stays bounded with the maximum of 10 tags per kind", () => {
    const ids = Array.from({ length: 10 }, (_, i) => `t${i}`);
    const a = person("a", { interest: ids, offer: ids, seek: ids });
    const b = person("b", { interest: ids, offer: ids, seek: ids });
    // 10 shared interests + 10 offers that meet seeks + 10 the other way (a tag may not be offer and seek, but the score is just a sum).
    expect(scoreMatch(a, b).score).toBe(10 * W.sharedInterest + 20 * W.offerMeetsSeek);
  });
});

describe("scoreMatch: an offer without a seek", () => {
  it("scores 0 when A offers something B only has as an interest", () => {
    expect(scoreMatch(person("a", { offer: ["x"] }), person("b", { interest: ["x"] }))).toEqual({ score: 0, reasons: [] });
  });

  it("scores 0 when both offer the same thing (offer to offer)", () => {
    expect(scoreMatch(person("a", { offer: ["x"] }), person("b", { offer: ["x"] }))).toEqual({ score: 0, reasons: [] });
  });

  it("scores 0 when both seek the same thing (seek to seek)", () => {
    expect(scoreMatch(person("a", { seek: ["x"] }), person("b", { seek: ["x"] }))).toEqual({ score: 0, reasons: [] });
  });

  it("scores 0 when only one side has an offer and the other has no tags at all", () => {
    expect(scoreMatch(person("a", { offer: ["x"] }), person("b"))).toEqual({ score: 0, reasons: [] });
    expect(scoreMatch(person("b"), person("a", { offer: ["x"] }))).toEqual({ score: 0, reasons: [] });
  });

  it("counts only the matching direction when one offer meets a seek and another does not", () => {
    const a = person("a", { offer: ["x", "y"] });
    const b = person("b", { seek: ["x"] });
    expect(scoreMatch(a, b)).toEqual({ score: W.offerMeetsSeek, reasons: [{ kind: "a_offers_b_seeks", tagIds: ["x"] }] });
  });
});

describe("scoreMatch: archived tags", () => {
  // Archiving a tag (NET-03) only stops people picking it again; it stays on the profiles that
  // have it, and the database (_is_match) still counts it. scoreMatch works on tag ids, so an
  // archived tag scores exactly like an active one.
  const names: Record<string, { name: string; archived: boolean }> = {
    cloud: { name: "Cloud hosting", archived: true },
    pay: { name: "Payments", archived: false },
  };

  it("scores an archived tag like any other", () => {
    const archived = scoreMatch(person("a", { seek: ["cloud"] }), person("b", { offer: ["cloud"] }));
    const active = scoreMatch(person("a", { seek: ["pay"] }), person("b", { offer: ["pay"] }));
    expect(archived.score).toBe(active.score);
    expect(archived.score).toBeGreaterThan(0);
  });

  it("still names an archived tag in the reason", () => {
    const row: CandidateRow = {
      attendee_id: "b", name: "Sample B", company: null, job_title: null, photo_path: null, group_id: null,
      interest_ids: [], offer_ids: ["cloud"], seek_ids: [],
    };
    const [rec] = buildRecommendations(person("me", { seek: ["cloud"] }), [row], [], (id) => names[id]?.name);
    expect(rec.reasons).toEqual(["Offers Cloud hosting, which you look for"]);
  });
});

describe("reasons never reveal tags outside the match", () => {
  // The viewer may see the reasons only: a person's other tags (their other interests, offers and
  // looking-for) are never part of a reason, however many they have.
  const NAMES: Record<string, string> = {
    shared: "Shared Topic", offer: "Offered Thing", private1: "Private Interest", private2: "Private Offer", private3: "Private Need",
  };
  const tagName = (id: string) => NAMES[id];

  it("mentions only the tags in the overlap", () => {
    const row: CandidateRow = {
      attendee_id: "b", name: "Sample B", company: null, job_title: null, photo_path: null, group_id: null,
      interest_ids: ["shared", "private1"], offer_ids: ["offer", "private2"], seek_ids: ["private3"],
    };
    const [rec] = buildRecommendations(person("me", { interest: ["shared"], seek: ["offer"] }), [row], [], tagName);
    const text = rec.reasons.join(" | ");
    expect(text).toContain("Shared Topic");
    expect(text).toContain("Offered Thing");
    for (const hidden of ["Private Interest", "Private Offer", "Private Need"]) expect(text).not.toContain(hidden);
    expect(JSON.stringify(rec)).not.toContain("private");
  });

  it("holds for generated tag sets: every tag named in a reason is in both people's overlapping kinds", () => {
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const pool = Array.from({ length: 12 }, (_, i) => `t${i}`);
    const pick = () => pool.filter(() => next() < 0.25);
    for (let round = 0; round < 200; round++) {
      const me = person("me", { interest: pick(), offer: pick(), seek: pick() });
      const them = { interest: pick(), offer: pick(), seek: pick() };
      const row: CandidateRow = {
        attendee_id: "b", name: "Sample B", company: null, job_title: null, photo_path: null, group_id: null,
        interest_ids: them.interest, offer_ids: them.offer, seek_ids: them.seek,
      };
      for (const rec of buildRecommendations(me, [row], [], (id) => id)) {
        const allowed = new Set([
          ...me.tags.interest.filter((t) => them.interest.includes(t)),
          ...me.tags.offer.filter((t) => them.seek.includes(t)),
          ...me.tags.seek.filter((t) => them.offer.includes(t)),
        ]);
        const named = rec.reasons.join(" ").match(/\bt\d+\b/g) ?? [];
        for (const id of named) expect(allowed.has(id)).toBe(true);
      }
    }
  });
});

describe("500 attendees", () => {
  const me = person("me", { interest: ["t1", "t2", "t3"], offer: ["t4"], seek: ["t5"] }, "Sample Me", "buyer");
  const rows: CandidateRow[] = Array.from({ length: 500 }, (_, i) => ({
    attendee_id: `a${String(i).padStart(3, "0")}`,
    name: `Generated Attendee ${String(i).padStart(3, "0")}`,
    company: null, job_title: null, photo_path: null, group_id: "seller",
    interest_ids: [`t${1 + (i % 6)}`], offer_ids: [`t${1 + ((i * 3) % 6)}`], seek_ids: [`t${1 + ((i * 5) % 6)}`],
  }));
  const rules: GroupRule[] = [{ fromGroupId: "buyer", toGroupId: "seller" }];

  it("ranks the top 20 in well under a second", () => {
    const started = performance.now();
    const top = buildRecommendations(me, rows, rules, (id) => id);
    const elapsed = performance.now() - started;
    expect(top).toHaveLength(20);
    expect(elapsed).toBeLessThan(500);
  });

  it("gives the same order whatever order the rows arrive in", () => {
    const shuffled = [...rows].sort((x, y) => (x.attendee_id.charCodeAt(3) * 7 + x.attendee_id.length) - (y.attendee_id.charCodeAt(3) * 7 + y.attendee_id.length) || y.attendee_id.localeCompare(x.attendee_id));
    expect(buildRecommendations(me, shuffled, rules, (id) => id).map((p) => p.id)).toEqual(
      buildRecommendations(me, rows, rules, (id) => id).map((p) => p.id),
    );
  });

  it("orders equal scores by name all the way down", () => {
    const ranked = rankRecommendations(
      me,
      rows.map((r) => ({ id: r.attendee_id, name: r.name, groupId: r.group_id, tags: { interest: r.interest_ids ?? [], offer: r.offer_ids ?? [], seek: r.seek_ids ?? [] } })),
      rules,
    );
    for (let i = 1; i < ranked.length; i++) {
      const [x, y] = [ranked[i - 1], ranked[i]];
      expect(x.score >= y.score).toBe(true);
      if (x.score === y.score) expect((x.attendee.name ?? "") <= (y.attendee.name ?? "")).toBe(true);
    }
  });
});
