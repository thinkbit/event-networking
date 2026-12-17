/**
 * People directory rules (NET-02): search, filters, sorting, paging and the visibility setting.
 * Pure functions, no I/O. Who may be SEEN at all is decided by the database (attendee_directory +
 * can_see_attendee); these helpers only narrow down what the database already returned.
 */
import { z } from "zod";

import type { TagKind, Visibility } from "@/lib/supabase/types";

/** One row of the directory as the page uses it (no email, user id or badge code exists here). */
export type DirectoryEntry = {
  id: string;
  name: string;
  jobTitle: string | null;
  company: string | null;
  bio: string | null;
  photoPath: string | null;
  groupId: string | null;
  /** Ids of the tags this attendee picked (any kind: interest, offer or seek). */
  tagIds: readonly string[];
  /** The same tag ids split by kind (interest / offer / seek). */
  tagsByKind?: Readonly<Record<TagKind, readonly string[]>>;
};

export type DirectoryFilters = {
  /** Free text: every word must appear in the name, company or job title. */
  q: string;
  /** Company name (exact, ignoring case and accents). */
  company: string;
  groupId: string;
  tagId: string;
  /** Narrows the tag filter to one kind; without a tag, keeps people with any tag of that kind. */
  kind: TagKind | "";
};

export const TAG_KIND_VALUES = ["interest", "offer", "seek"] as const satisfies readonly TagKind[];

export const EMPTY_FILTERS: Readonly<DirectoryFilters> = Object.freeze({
  q: "",
  company: "",
  groupId: "",
  tagId: "",
  kind: "",
});

export const DIRECTORY_PAGE_SIZE = 24;
export const MAX_SEARCH_LENGTH = 100;

/** Lowercase, strip accents ("Peña" matches "pena"), collapse whitespace. */
export function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function hasActiveFilters(filters: DirectoryFilters): boolean {
  return normalizeText(filters.q) !== "" || filters.company !== "" || filters.groupId !== "" || filters.tagId !== "" || filters.kind !== "";
}

/** How many of the filters behind the "Filters" button are set (the search text is not counted). */
export function activeFilterCount(filters: DirectoryFilters): number {
  return [filters.company, filters.groupId, filters.tagId, filters.kind].filter((value) => value !== "").length;
}

/** True when the entry satisfies every active filter (they combine with AND). */
export function matchesFilters(entry: DirectoryEntry, filters: DirectoryFilters): boolean {
  const words = normalizeText(filters.q).split(" ").filter(Boolean);
  if (words.length > 0) {
    const haystack = normalizeText(`${entry.name} ${entry.company ?? ""} ${entry.jobTitle ?? ""}`);
    if (!words.every((word) => haystack.includes(word))) return false;
  }
  if (filters.company !== "" && normalizeText(entry.company) !== normalizeText(filters.company)) return false;
  if (filters.groupId !== "" && entry.groupId !== filters.groupId) return false;
  if (filters.tagId !== "") {
    const ids = filters.kind !== "" ? (entry.tagsByKind?.[filters.kind] ?? []) : entry.tagIds;
    if (!ids.includes(filters.tagId)) return false;
  } else if (filters.kind !== "" && (entry.tagsByKind?.[filters.kind] ?? []).length === 0) {
    return false;
  }
  return true;
}

/** Name order, ignoring case and accents; ties by id so the order is stable. */
export function sortDirectory<T extends Pick<DirectoryEntry, "id" | "name">>(entries: readonly T[]): T[] {
  return [...entries].sort(
    (a, b) => normalizeText(a.name).localeCompare(normalizeText(b.name)) || a.id.localeCompare(b.id),
  );
}

export function filterDirectory(entries: readonly DirectoryEntry[], filters: DirectoryFilters): DirectoryEntry[] {
  return sortDirectory(entries.filter((entry) => matchesFilters(entry, filters)));
}

/** Distinct company names for the filter list (case/accent-insensitive), sorted. */
export function companyOptions(entries: readonly Pick<DirectoryEntry, "company">[]): string[] {
  const byKey = new Map<string, string>();
  for (const { company } of entries) {
    const name = company?.trim();
    if (name && !byKey.has(normalizeText(name))) byKey.set(normalizeText(name), name);
  }
  return [...byKey.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, name]) => name);
}

export type Page<T> = { items: T[]; page: number; pageCount: number; total: number };

/** 1-based page, clamped to the last page. */
export function paginate<T>(items: readonly T[], page: number, pageSize = DIRECTORY_PAGE_SIZE): Page<T> {
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, Math.trunc(page) || 1), pageCount);
  return { items: items.slice((current - 1) * pageSize, current * pageSize), page: current, pageCount, total };
}

type RawParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

const uuidOrEmpty = z.union([z.literal(""), z.uuid()]).catch("");

/**
 * Reads the filters from the page's query string (`?q=&company=&group=&tag=&page=`). Anything
 * invalid is dropped instead of failing, so a hand-edited URL never breaks the page.
 */
export function parseDirectoryParams(params: RawParams): { filters: DirectoryFilters; page: number } {
  const q = first(params.q).replace(/\s+/g, " ").trim().slice(0, MAX_SEARCH_LENGTH);
  const company = first(params.company).trim().slice(0, 200);
  const page = Number.parseInt(first(params.page), 10);
  return {
    filters: {
      q,
      company,
      groupId: uuidOrEmpty.parse(first(params.group)),
      tagId: uuidOrEmpty.parse(first(params.tag)),
      kind: TAG_KIND_VALUES.find((k) => k === first(params.kind)) ?? "",
    },
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

/** Query string for a directory link ("" when nothing is set); empty values are left out. */
export function directoryQuery(filters: DirectoryFilters, page = 1): string {
  const search = new URLSearchParams();
  if (filters.q) search.set("q", filters.q);
  if (filters.company) search.set("company", filters.company);
  if (filters.groupId) search.set("group", filters.groupId);
  if (filters.tagId) search.set("tag", filters.tagId);
  if (filters.kind) search.set("kind", filters.kind);
  if (page > 1) search.set("page", String(page));
  const text = search.toString();
  return text ? `?${text}` : "";
}

// ------------------------------------------------------------------------------------------
// Visibility setting (attendees.visibility; enforced by networking.can_see_attendee)
// ------------------------------------------------------------------------------------------

export const VISIBILITY_OPTIONS: ReadonlyArray<{ value: Visibility; label: string; description: string }> = [
  {
    value: "everyone",
    label: "Everyone at the event",
    description: "All attendees of this event can find you in the directory and open your profile.",
  },
  {
    value: "matches",
    label: "Only people I match with",
    description:
      "Only attendees who match your interests and what you offer or look for (and whose group may meet yours) see you, plus anyone you have a meeting request with.",
  },
  {
    value: "hidden",
    label: "Hidden",
    description:
      "You do not appear in the directory or search for other attendees. Organizers still see you, and people you already have a meeting request or meeting with can still open your profile from it.",
  },
];

export const visibilitySchema = z.enum(["everyone", "matches", "hidden"], {
  error: "Choose who can see your profile.",
});
