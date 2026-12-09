import { describe, expect, it } from "vitest";

import {
  checkTagSelection,
  conflictingKind,
  diffSelection,
  emptySelection,
  filterByTag,
  isNameTaken,
  MAX_TAGS_PER_KIND,
  moveInOrder,
  nextSortOrder,
  normalizeSelection,
  normalizeTagName,
  pickProblem,
  selectionFromRows,
  sortByOrder,
  tagPickMessage,
  toggleTag,
  type PickableTag,
  type TagSelection,
} from "./tags";

const tag = (id: string, archived = false): PickableTag => ({ id, archived });
const tags = Array.from({ length: 12 }, (_, i) => tag(`t${i + 1}`));
const ids = (n: number) => tags.slice(0, n).map((t) => t.id);

function sel(partial: Partial<TagSelection>): TagSelection {
  return { ...emptySelection(), ...partial };
}

describe("selection helpers", () => {
  it("normalizeSelection removes duplicates per kind and fills missing kinds", () => {
    expect(normalizeSelection({ interest: ["a", "b", "a"] })).toEqual({ interest: ["a", "b"], offer: [], seek: [] });
  });

  it("selectionFromRows groups attendee_tags rows by kind", () => {
    expect(
      selectionFromRows([
        { tag_id: "a", kind: "interest" },
        { tag_id: "b", kind: "seek" },
        { tag_id: "a", kind: "offer" },
        { tag_id: "a", kind: "interest" },
      ]),
    ).toEqual({ interest: ["a"], offer: ["a"], seek: ["b"] });
  });

  it("offer and seek conflict with each other; interests with nothing", () => {
    expect(conflictingKind("offer")).toBe("seek");
    expect(conflictingKind("seek")).toBe("offer");
    expect(conflictingKind("interest")).toBeNull();
  });
});

describe("pickProblem / toggleTag", () => {
  it("adds and removes a tag without mutating the input", () => {
    const start = emptySelection();
    const added = toggleTag(start, "interest", tag("t1"));
    expect(added).toEqual({ selection: sel({ interest: ["t1"] }), problem: null });
    expect(start.interest).toEqual([]);
    expect(toggleTag(added.selection, "interest", tag("t1")).selection).toEqual(emptySelection());
  });

  it("allows the same tag as interest and offer, or interest and seek", () => {
    const s = sel({ interest: ["t1"], offer: ["t1"] });
    expect(pickProblem(s, "seek", tag("t2"))).toBeNull();
    expect(pickProblem(sel({ interest: ["t1"] }), "seek", tag("t1"))).toBeNull();
  });

  it("refuses a tag as offer when it is already a seek, and the other way round", () => {
    expect(pickProblem(sel({ seek: ["t1"] }), "offer", tag("t1"))).toEqual({ code: "offer_and_seek", tagId: "t1" });
    const result = toggleTag(sel({ offer: ["t1"] }), "seek", tag("t1"));
    expect(result.problem).toEqual({ code: "offer_and_seek", tagId: "t1" });
    expect(result.selection).toEqual(sel({ offer: ["t1"] }));
  });

  it(`limits each kind to ${MAX_TAGS_PER_KIND} tags`, () => {
    const full = sel({ offer: ids(10) });
    expect(pickProblem(full, "offer", tag("t11"))).toEqual({ code: "too_many", kind: "offer", count: 11 });
    // The limit is per kind.
    expect(pickProblem(full, "interest", tag("t11"))).toBeNull();
    // Removing from a full kind always works.
    expect(toggleTag(full, "offer", tag("t1")).selection.offer).toHaveLength(9);
  });

  it("refuses to newly pick an archived tag but lets an existing one be removed", () => {
    expect(pickProblem(emptySelection(), "interest", tag("t1", true))).toEqual({
      code: "archived",
      kind: "interest",
      tagId: "t1",
    });
    const kept = sel({ interest: ["t1"] });
    expect(pickProblem(kept, "interest", tag("t1", true))).toBeNull();
    expect(toggleTag(kept, "interest", tag("t1", true))).toEqual({ selection: emptySelection(), problem: null });
  });
});

describe("checkTagSelection", () => {
  it("accepts a valid selection", () => {
    expect(checkTagSelection(sel({ interest: ["t1", "t2"], offer: ["t3"], seek: ["t4"] }), { tags })).toEqual([]);
  });

  it("reports unknown tags", () => {
    expect(checkTagSelection(sel({ seek: ["nope"] }), { tags })).toEqual([
      { code: "unknown_tag", kind: "seek", tagId: "nope" },
    ]);
  });

  it("reports more than 10 tags in a kind (after de-duplication)", () => {
    expect(checkTagSelection(sel({ interest: ids(11) }), { tags })).toEqual([
      { code: "too_many", kind: "interest", count: 11 },
    ]);
    expect(checkTagSelection(sel({ interest: [...ids(10), "t1"] }), { tags })).toEqual([]);
  });

  it("reports a tag that is both offer and seek", () => {
    expect(checkTagSelection(sel({ offer: ["t1", "t2"], seek: ["t2"] }), { tags })).toEqual([
      { code: "offer_and_seek", tagId: "t2" },
    ]);
  });

  it("keeps archived tags the attendee already had, rejects new ones", () => {
    const withArchived = [...tags, tag("old", true)];
    const current = sel({ interest: ["old"] });
    expect(checkTagSelection(sel({ interest: ["old", "t1"] }), { tags: withArchived, current })).toEqual([]);
    expect(checkTagSelection(sel({ offer: ["old"] }), { tags: withArchived, current })).toEqual([
      { code: "archived", kind: "offer", tagId: "old" },
    ]);
  });
});

describe("tagPickMessage", () => {
  it("gives a clear message for every problem", () => {
    expect(tagPickMessage({ code: "too_many", kind: "offer", count: 11 })).toBe(
      "You can pick at most 10 offers. Remove one first.",
    );
    expect(tagPickMessage({ code: "too_many", kind: "seek", count: 11 })).toMatch(/at most 10 things you look for/);
    expect(tagPickMessage({ code: "offer_and_seek", tagId: "t1" }, "Fintech")).toBe(
      '"Fintech" can be something you offer or something you look for, not both.',
    );
    expect(tagPickMessage({ code: "archived", kind: "interest", tagId: "t1" })).toMatch(/archived/);
    expect(tagPickMessage({ code: "unknown_tag", kind: "interest", tagId: "x" })).toMatch(/Refresh/);
  });
});

describe("diffSelection", () => {
  it("lists additions and removals per kind", () => {
    expect(diffSelection(sel({ interest: ["a"], seek: ["b"] }), sel({ interest: ["a", "c"], offer: ["b"] }))).toEqual({
      added: [
        { kind: "interest", tagId: "c" },
        { kind: "offer", tagId: "b" },
      ],
      removed: [{ kind: "seek", tagId: "b" }],
    });
  });
});

describe("filterByTag", () => {
  const people = [
    { id: "p1", tags: sel({ interest: ["a"], offer: ["b"] }) },
    { id: "p2", tags: sel({ seek: ["b"] }) },
    { id: "p3", tags: emptySelection() },
  ];

  it("returns everyone without a filter", () => {
    expect(filterByTag(people, { tagId: null, kind: null }).map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
  });

  it("filters by tag in any kind or in one kind", () => {
    expect(filterByTag(people, { tagId: "b", kind: null }).map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(filterByTag(people, { tagId: "b", kind: "offer" }).map((p) => p.id)).toEqual(["p1"]);
    expect(filterByTag(people, { tagId: "b", kind: "seek" }).map((p) => p.id)).toEqual(["p2"]);
  });

  it("filters by kind only (anyone who offers something)", () => {
    expect(filterByTag(people, { tagId: null, kind: "offer" }).map((p) => p.id)).toEqual(["p1"]);
  });
});

describe("names", () => {
  it("normalizes like the database trigger", () => {
    expect(normalizeTagName("  Metro   Manila \n")).toBe("Metro Manila");
  });

  it("detects names already used in the event, ignoring case, spaces and the item itself", () => {
    const existing = [
      { id: "1", name: "Fintech" },
      { id: "2", name: "Cloud hosting" },
    ];
    expect(isNameTaken(" fintech ", existing)).toBe(true);
    expect(isNameTaken("cloud   HOSTING", existing)).toBe(true);
    expect(isNameTaken("Fintech", existing, "1")).toBe(false);
    expect(isNameTaken("Agritech", existing)).toBe(false);
  });
});

describe("ordering", () => {
  const items = [
    { id: "a", name: "A", sort_order: 1 },
    { id: "b", name: "B", sort_order: 2 },
    { id: "c", name: "C", sort_order: 3 },
  ];

  it("sorts by sort_order, then name", () => {
    expect(sortByOrder([{ id: "x", name: "Z", sort_order: 0 }, { id: "y", name: "A", sort_order: 0 }]).map((i) => i.id)).toEqual([
      "y",
      "x",
    ]);
  });

  it("moves an item up or down and returns only changed rows", () => {
    expect(moveInOrder(items, "c", "up")).toEqual([
      { id: "c", sort_order: 2 },
      { id: "b", sort_order: 3 },
    ]);
    expect(moveInOrder(items, "a", "down")).toEqual([
      { id: "b", sort_order: 1 },
      { id: "a", sort_order: 2 },
    ]);
  });

  it("does nothing at the edges or for unknown ids", () => {
    expect(moveInOrder(items, "a", "up")).toEqual([]);
    expect(moveInOrder(items, "c", "down")).toEqual([]);
    expect(moveInOrder(items, "zzz", "up")).toEqual([]);
  });

  it("renumbers items that share a sort_order", () => {
    const tied = [
      { id: "a", name: "A", sort_order: 0 },
      { id: "b", name: "B", sort_order: 0 },
    ];
    expect(moveInOrder(tied, "b", "up")).toEqual([
      { id: "b", sort_order: 1 },
      { id: "a", sort_order: 2 },
    ]);
  });

  it("appends new items after the last one", () => {
    expect(nextSortOrder(items)).toBe(4);
    expect(nextSortOrder([])).toBe(1);
  });
});
