// NET-03-3: the three rules of the module, written down once and checked from the outside.
//   1. tag limits: at most 10 tags per kind (interest, offer, seek);
//   2. the offer/seek rule: a tag cannot be both offered and sought by one person;
//   3. the group-rule lookup, in both directions: "from may request to" is not "to may request from".
// The database has the same rules (attendee_tags_rules, _group_pair_allowed); the SQL twin of the
// group matrix is supabase/tests/interests_intents_security.test.sql.
import { describe, expect, it } from "vitest";

import { buildRuleGrid, groupReach, type GroupSummary } from "./groups";
import { canMeet, isGroupPairAllowed, type GroupRule } from "./matching";
import {
  checkTagSelection,
  emptySelection,
  MAX_TAGS_PER_KIND,
  movedMessage,
  pickProblem,
  TAG_KIND_LABELS,
  TAG_KINDS,
  toggleTag,
  type TagSelection,
} from "./tags";

const tag = (n: number) => `d1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const tags = (from: number, count: number) => Array.from({ length: count }, (_, i) => tag(from + i));
const ALL_TAGS = Array.from({ length: 40 }, (_, i) => ({ id: tag(i + 1), archived: false }));

describe("tag limits", () => {
  it("is ten per kind", () => {
    expect(MAX_TAGS_PER_KIND).toBe(10);
  });

  it.each(TAG_KINDS)("accepts exactly 10 %s tags and refuses the 11th", (kind) => {
    const ten: TagSelection = { ...emptySelection(), [kind]: tags(1, 10) };
    expect(checkTagSelection(ten, { tags: ALL_TAGS })).toEqual([]);
    expect(pickProblem(ten, kind, { id: tag(11), archived: false })).toEqual({ code: "too_many", kind, count: 11 });

    const eleven: TagSelection = { ...emptySelection(), [kind]: tags(1, 11) };
    expect(checkTagSelection(eleven, { tags: ALL_TAGS })).toEqual([{ code: "too_many", kind, count: 11 }]);
  });

  it("counts each kind on its own: 10 interests do not use up the offers or the seeks", () => {
    const full: TagSelection = { interest: tags(1, 10), offer: tags(11, 10), seek: tags(21, 10) };
    expect(checkTagSelection(full, { tags: ALL_TAGS })).toEqual([]);
    // The same tag may be an interest and an offer (or seek): it counts once in each kind.
    const overlap: TagSelection = { interest: tags(1, 10), offer: tags(1, 10), seek: tags(11, 10) };
    expect(checkTagSelection(overlap, { tags: ALL_TAGS })).toEqual([]);
  });

  it("does not count a duplicate twice", () => {
    const nineAndRepeat: TagSelection = { ...emptySelection(), interest: [...tags(1, 10), tag(1), tag(2)] };
    expect(checkTagSelection(nineAndRepeat, { tags: ALL_TAGS })).toEqual([]);
  });

  it("lets a full kind lose a tag and take another one", () => {
    const full: TagSelection = { ...emptySelection(), offer: tags(1, 10) };
    const removed = toggleTag(full, "offer", { id: tag(1), archived: false });
    expect(removed.problem).toBeNull();
    expect(removed.selection.offer).toHaveLength(9);
    const added = toggleTag(removed.selection, "offer", { id: tag(11), archived: false });
    expect(added.problem).toBeNull();
    expect(added.selection.offer).toHaveLength(10);
  });

  it("refuses the 11th tag in the picker without changing the selection", () => {
    const full: TagSelection = { ...emptySelection(), seek: tags(1, 10) };
    const result = toggleTag(full, "seek", { id: tag(11), archived: false });
    expect(result.problem).toEqual({ code: "too_many", kind: "seek", count: 11 });
    expect(result.selection).toBe(full);
  });
});

describe("the offer/seek rule", () => {
  const T = { id: tag(1), archived: false };

  it("refuses to offer what you look for, and to look for what you offer", () => {
    const seeking: TagSelection = { ...emptySelection(), seek: [T.id] };
    const offering: TagSelection = { ...emptySelection(), offer: [T.id] };
    expect(pickProblem(seeking, "offer", T)).toEqual({ code: "offer_and_seek", tagId: T.id });
    expect(pickProblem(offering, "seek", T)).toEqual({ code: "offer_and_seek", tagId: T.id });
  });

  it("allows an interest together with an offer or a seek, in either order", () => {
    for (const other of ["offer", "seek"] as const) {
      const first: TagSelection = { ...emptySelection(), [other]: [T.id] };
      expect(pickProblem(first, "interest", T)).toBeNull();
      const second: TagSelection = { ...emptySelection(), interest: [T.id] };
      expect(pickProblem(second, other, T)).toBeNull();
    }
  });

  it("flags a complete selection that has the same tag as offer and seek, once per tag", () => {
    const next: TagSelection = { interest: [], offer: [tag(1), tag(2)], seek: [tag(2), tag(1), tag(3)] };
    expect(checkTagSelection(next, { tags: ALL_TAGS })).toEqual([
      { code: "offer_and_seek", tagId: tag(1) },
      { code: "offer_and_seek", tagId: tag(2) },
    ]);
  });

  it("is about one person: two people may offer and seek the same tag", () => {
    const alice: TagSelection = { ...emptySelection(), offer: [tag(1)] };
    const bob: TagSelection = { ...emptySelection(), seek: [tag(1)] };
    expect(checkTagSelection(alice, { tags: ALL_TAGS })).toEqual([]);
    expect(checkTagSelection(bob, { tags: ALL_TAGS })).toEqual([]);
  });

  it("lets a person move a tag from seek to offer in one save", () => {
    const next: TagSelection = { ...emptySelection(), offer: [tag(1)] };
    const current: TagSelection = { ...emptySelection(), seek: [tag(1)] };
    expect(checkTagSelection(next, { tags: ALL_TAGS, current })).toEqual([]);
  });
});

describe("the group-rule lookup, in both directions", () => {
  const G = {
    buyer: "f0000000-0000-4000-8000-000000000001",
    seller: "f0000000-0000-4000-8000-000000000002",
    sponsor: "f0000000-0000-4000-8000-000000000003",
    speaker: "f0000000-0000-4000-8000-000000000004",
  } as const;
  type Name = keyof typeof G;
  const NAMES = Object.keys(G) as Name[];
  const rule = (from: Name, to: Name): GroupRule => ({ fromGroupId: G[from], toGroupId: G[to] });

  // supabase/seed.sql: buyer<->seller, buyer<->sponsor, buyer<->speaker, seller<->speaker, both ways.
  const SEED: GroupRule[] = [
    rule("buyer", "seller"), rule("seller", "buyer"),
    rule("buyer", "sponsor"), rule("sponsor", "buyer"),
    rule("buyer", "speaker"), rule("speaker", "buyer"),
    rule("seller", "speaker"), rule("speaker", "seller"),
  ];
  const SEED_PAIRS = new Set(SEED.map((r) => `${r.fromGroupId}>${r.toGroupId}`));

  it("allows exactly the 8 seed pairs and refuses the other 8 of the 16", () => {
    let allowed = 0;
    let refused = 0;
    for (const from of NAMES) {
      for (const to of NAMES) {
        const expected = SEED_PAIRS.has(`${G[from]}>${G[to]}`);
        expect(isGroupPairAllowed(G[from], G[to], SEED), `${from} -> ${to}`).toBe(expected);
        if (expected) allowed += 1;
        else refused += 1;
      }
    }
    expect([allowed, refused]).toEqual([8, 8]);
  });

  it("refuses a group asking its own members and sponsor <-> seller / sponsor <-> speaker", () => {
    for (const name of NAMES) expect(isGroupPairAllowed(G[name], G[name], SEED)).toBe(false);
    expect(isGroupPairAllowed(G.sponsor, G.seller, SEED)).toBe(false);
    expect(isGroupPairAllowed(G.seller, G.sponsor, SEED)).toBe(false);
    expect(isGroupPairAllowed(G.sponsor, G.speaker, SEED)).toBe(false);
    expect(isGroupPairAllowed(G.speaker, G.sponsor, SEED)).toBe(false);
  });

  it("is directional: a one-way rule allows one direction only", () => {
    const oneWay = [rule("sponsor", "buyer")];
    expect(isGroupPairAllowed(G.sponsor, G.buyer, oneWay)).toBe(true);
    expect(isGroupPairAllowed(G.buyer, G.sponsor, oneWay)).toBe(false);
    // canMeet is the "either direction" view used for who may be recommended.
    expect(canMeet({ groupId: G.sponsor } as never, { groupId: G.buyer } as never, oneWay)).toBe(true);
    expect(canMeet({ groupId: G.buyer } as never, { groupId: G.sponsor } as never, oneWay)).toBe(true);
    expect(canMeet({ groupId: G.seller } as never, { groupId: G.sponsor } as never, oneWay)).toBe(false);
  });

  it("an event without rules lets everyone meet, even people without a group", () => {
    expect(isGroupPairAllowed(G.buyer, G.buyer, [])).toBe(true);
    expect(isGroupPairAllowed(null, G.seller, [])).toBe(true);
    expect(isGroupPairAllowed(null, null, [])).toBe(true);
  });

  it("once there are rules, a person without a group can neither ask nor be asked", () => {
    for (const name of NAMES) {
      expect(isGroupPairAllowed(null, G[name], SEED)).toBe(false);
      expect(isGroupPairAllowed(G[name], null, SEED)).toBe(false);
    }
    expect(isGroupPairAllowed(null, null, SEED)).toBe(false);
  });

  it("ignores a rule of another event's group", () => {
    const foreign: GroupRule[] = [{ fromGroupId: "f0000000-0000-4000-8000-000000000021", toGroupId: "f0000000-0000-4000-8000-000000000021" }];
    // The event "has rules", but none of them is about these groups.
    expect(isGroupPairAllowed(G.buyer, G.seller, foreign)).toBe(false);
  });

  it("the grid and the reach lists give the same answers as the lookup, in both directions", () => {
    const groups: GroupSummary[] = NAMES.map((name) => ({ id: G[name], name }));
    const grid = buildRuleGrid(groups, SEED);
    for (const row of grid) {
      for (const cell of row.cells) {
        expect(cell.allowed).toBe(isGroupPairAllowed(row.from.id, cell.to.id, SEED));
      }
    }
    const buyer = groupReach(G.buyer, groups, SEED);
    expect(buyer.canRequest.map((g) => g.name)).toEqual(["seller", "sponsor", "speaker"]);
    expect(buyer.canBeRequestedBy.map((g) => g.name)).toEqual(["seller", "sponsor", "speaker"]);

    const oneWay = [rule("sponsor", "buyer")];
    expect(groupReach(G.sponsor, groups, oneWay).canRequest.map((g) => g.name)).toEqual(["buyer"]);
    expect(groupReach(G.sponsor, groups, oneWay).canBeRequestedBy).toEqual([]);
    expect(groupReach(G.buyer, groups, oneWay).canRequest).toEqual([]);
    expect(groupReach(G.buyer, groups, oneWay).canBeRequestedBy.map((g) => g.name)).toEqual(["sponsor"]);
  });
});

// NET-03-4: one set of words per kind on every screen, and nothing that tells the kinds apart by colour alone.
describe("the words for each kind", () => {
  it("gives every kind its own heading, list heading, noun and announcement words", () => {
    const labels = TAG_KINDS.map((kind) => TAG_KIND_LABELS[kind]);
    for (const field of ["title", "group", "noun", "list"] as const) {
      expect(new Set(labels.map((l) => l[field])).size, field).toBe(3);
      for (const l of labels) expect(l[field].trim()).not.toBe("");
    }
  });

  it("speaks about the viewer in the picker and about anyone in lists", () => {
    expect(TAG_KINDS.map((k) => TAG_KIND_LABELS[k].title)).toEqual(["Interests", "I offer", "I'm looking for"]);
    expect(TAG_KINDS.map((k) => TAG_KIND_LABELS[k].group)).toEqual(["Interests", "Offers", "Looking for"]);
    expect(TAG_KINDS.map((k) => TAG_KIND_LABELS[k].noun)).toEqual(["interest", "offer", "looking for"]);
  });
});

describe("movedMessage", () => {
  const items = [{ id: "a", name: "Fintech" }];
  it("names the item that moved", () => {
    expect(movedMessage(items, "a", "up")).toBe("Fintech moved up.");
    expect(movedMessage(items, "a", "down")).toBe("Fintech moved down.");
  });
  it("still says something when the item is unknown", () => {
    expect(movedMessage(items, "zzz", "up")).toBe("Moved up.");
    expect(movedMessage(null, "a", "down")).toBe("Moved down.");
  });
});
