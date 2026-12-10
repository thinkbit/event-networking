import { describe, expect, it } from "vitest";

import {
  DIRECTORY_PAGE_SIZE,
  EMPTY_FILTERS,
  VISIBILITY_OPTIONS,
  companyOptions,
  directoryQuery,
  filterDirectory,
  activeFilterCount,
  hasActiveFilters,
  normalizeText,
  paginate,
  parseDirectoryParams,
  sortDirectory,
  visibilitySchema,
  type DirectoryEntry,
} from "./directory";

const BUYER = "f0000000-0000-4000-8000-000000000001";
const SELLER = "f0000000-0000-4000-8000-000000000002";
const FINTECH = "d1000000-0000-4000-8000-000000000001";
const AI = "d1000000-0000-4000-8000-000000000011";

const entry = (over: Partial<DirectoryEntry> & Pick<DirectoryEntry, "id" | "name">): DirectoryEntry => ({
  jobTitle: null,
  company: null,
  bio: null,
  photoPath: null,
  groupId: null,
  tagIds: [],
  ...over,
});

const people: DirectoryEntry[] = [
  entry({ id: "3", name: "Sample Attendee 03", company: "Sample Farms Coop", jobTitle: "Operations Manager", groupId: BUYER, tagIds: [FINTECH] }),
  entry({ id: "1", name: "Sample Attendee 01", company: "Sample Retail Corp", jobTitle: "Procurement Lead", groupId: BUYER, tagIds: [FINTECH, AI] }),
  entry({ id: "2", name: "Sample Attendee 02", company: "sample retail corp", jobTitle: "Sales Director", groupId: SELLER, tagIds: [AI] }),
  entry({ id: "4", name: "Sample Peña 04", company: null, jobTitle: null }),
];

const ids = (list: readonly { id: string }[]) => list.map((p) => p.id);

describe("normalizeText", () => {
  it("lowercases, strips accents and collapses spaces", () => {
    expect(normalizeText("  Sample   PEÑA ")).toBe("sample pena");
    expect(normalizeText(null)).toBe("");
  });
});

describe("filterDirectory", () => {
  it("returns everyone, sorted by name, when no filter is set", () => {
    expect(ids(filterDirectory(people, EMPTY_FILTERS))).toEqual(["1", "2", "3", "4"]);
    expect(hasActiveFilters(EMPTY_FILTERS)).toBe(false);
  });

  it("searches name, company and job title, ignoring case and accents", () => {
    expect(ids(filterDirectory(people, { ...EMPTY_FILTERS, q: "attendee 01" }))).toEqual(["1"]);
    expect(ids(filterDirectory(people, { ...EMPTY_FILTERS, q: "FARMS" }))).toEqual(["3"]);
    expect(ids(filterDirectory(people, { ...EMPTY_FILTERS, q: "procurement" }))).toEqual(["1"]);
    expect(ids(filterDirectory(people, { ...EMPTY_FILTERS, q: "pena" }))).toEqual(["4"]);
  });

  it("requires every word of the search to match, in any field", () => {
    expect(ids(filterDirectory(people, { ...EMPTY_FILTERS, q: "retail director" }))).toEqual(["2"]);
    expect(filterDirectory(people, { ...EMPTY_FILTERS, q: "retail nonexistent" })).toEqual([]);
  });

  it("does not search the bio or treat special characters as patterns", () => {
    const withBio = [entry({ id: "9", name: "Sample 09", bio: "secretword" })];
    expect(filterDirectory(withBio, { ...EMPTY_FILTERS, q: "secretword" })).toEqual([]);
    expect(filterDirectory(people, { ...EMPTY_FILTERS, q: "%" })).toEqual([]);
    expect(filterDirectory(people, { ...EMPTY_FILTERS, q: "a,b)(" })).toEqual([]);
  });

  it("filters by company (same company written in different cases counts once)", () => {
    expect(ids(filterDirectory(people, { ...EMPTY_FILTERS, company: "Sample Retail Corp" }))).toEqual(["1", "2"]);
  });

  it("filters by attendee group and by tag", () => {
    expect(ids(filterDirectory(people, { ...EMPTY_FILTERS, groupId: SELLER }))).toEqual(["2"]);
    expect(ids(filterDirectory(people, { ...EMPTY_FILTERS, tagId: AI }))).toEqual(["1", "2"]);
    expect(ids(filterDirectory(people, { ...EMPTY_FILTERS, tagId: FINTECH }))).toEqual(["1", "3"]);
  });

  it("narrows the tag filter by kind (interest, offer, seek)", () => {
    const withKinds = people.map((p) =>
      p.id === "1" ? { ...p, tagsByKind: { interest: [], offer: [AI], seek: [] } } : p,
    );
    expect(ids(filterDirectory(withKinds, { ...EMPTY_FILTERS, kind: "offer" }))).toEqual(["1"]);
    expect(ids(filterDirectory(withKinds, { ...EMPTY_FILTERS, kind: "offer", tagId: AI }))).toEqual(["1"]);
    expect(filterDirectory(withKinds, { ...EMPTY_FILTERS, kind: "seek", tagId: AI })).toEqual([]);
  });

  it("combines filters with AND, and clearing them restores the full list", () => {
    const narrowed = filterDirectory(people, { q: "sample", company: "Sample Retail Corp", groupId: BUYER, tagId: AI, kind: "" });
    expect(ids(narrowed)).toEqual(["1"]);
    expect(hasActiveFilters({ ...EMPTY_FILTERS, tagId: AI })).toBe(true);
    expect(ids(filterDirectory(people, EMPTY_FILTERS))).toHaveLength(people.length);
  });

  it("does not change the input", () => {
    const copy = [...people];
    filterDirectory(people, { ...EMPTY_FILTERS, q: "attendee" });
    expect(people).toEqual(copy);
  });
});

describe("companyOptions", () => {
  it("lists distinct companies once, sorted, skipping empty ones", () => {
    expect(companyOptions(people)).toEqual(["Sample Farms Coop", "Sample Retail Corp"]);
    expect(companyOptions([{ company: "  " }, { company: null }])).toEqual([]);
  });
});

describe("sortDirectory", () => {
  it("is stable for equal names and ignores accents", () => {
    const sorted = sortDirectory([
      entry({ id: "b", name: "Zed" }),
      entry({ id: "a2", name: "Ana" }),
      entry({ id: "a1", name: "Ana" }),
      entry({ id: "e", name: "Émile" }),
    ]);
    expect(ids(sorted)).toEqual(["a1", "a2", "e", "b"]);
  });
});

describe("paginate", () => {
  const items = Array.from({ length: 50 }, (_, i) => i + 1);

  it("slices a page and reports the totals", () => {
    const page = paginate(items, 2);
    expect(page.items).toHaveLength(DIRECTORY_PAGE_SIZE);
    expect(page.items[0]).toBe(DIRECTORY_PAGE_SIZE + 1);
    expect(page).toMatchObject({ page: 2, pageCount: 3, total: 50 });
  });

  it("clamps out-of-range and invalid pages", () => {
    expect(paginate(items, 99).page).toBe(3);
    expect(paginate(items, 0).page).toBe(1);
    expect(paginate(items, Number.NaN).page).toBe(1);
    expect(paginate([], 1)).toEqual({ items: [], page: 1, pageCount: 1, total: 0 });
  });
});

describe("parseDirectoryParams / directoryQuery", () => {
  it("reads valid values and drops invalid ones", () => {
    const parsed = parseDirectoryParams({ q: "  sample   retail ", company: "Sample Co", group: BUYER, tag: "not-a-uuid", page: "3" });
    expect(parsed).toEqual({
      filters: { q: "sample retail", company: "Sample Co", groupId: BUYER, tagId: "", kind: "" },
      page: 3,
    });
  });

  it("uses the first value of a repeated parameter and defaults the page", () => {
    expect(parseDirectoryParams({ q: ["a", "b"], page: "-2" })).toEqual({ filters: { ...EMPTY_FILTERS, q: "a" }, page: 1 });
    expect(parseDirectoryParams({}).page).toBe(1);
  });

  it("limits the search text length", () => {
    expect(parseDirectoryParams({ q: "x".repeat(500) }).filters.q).toHaveLength(100);
  });

  it("builds a query string without empty values, and round-trips", () => {
    expect(directoryQuery(EMPTY_FILTERS)).toBe("");
    const filters = { q: "a b", company: "Sample & Co", groupId: BUYER, tagId: AI, kind: "offer" as const };
    const query = directoryQuery(filters, 2);
    const parsed = parseDirectoryParams(Object.fromEntries(new URLSearchParams(query)));
    expect(parsed).toEqual({ filters, page: 2 });
  });
});

describe("visibility setting", () => {
  it("offers everyone, matches and hidden", () => {
    expect(VISIBILITY_OPTIONS.map((o) => o.value)).toEqual(["everyone", "matches", "hidden"]);
  });

  it("accepts only the three values", () => {
    expect(visibilitySchema.parse("matches")).toBe("matches");
    expect(visibilitySchema.safeParse("friends").success).toBe(false);
    expect(visibilitySchema.safeParse(undefined).success).toBe(false);
  });
});

describe("activeFilterCount", () => {
  it("counts the filters in the sheet and ignores the search text", () => {
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...EMPTY_FILTERS, q: "retail" })).toBe(0);
    expect(activeFilterCount({ ...EMPTY_FILTERS, company: "Sample Retail Corp", groupId: BUYER })).toBe(2);
    expect(activeFilterCount({ q: "x", company: "c", groupId: BUYER, tagId: AI, kind: "offer" })).toBe(4);
  });
});
