/**
 * Interests & intents (NET-03): tag picking rules. Pure functions, no I/O.
 *
 * The database enforces the same rules (trigger networking.attendee_tags_rules and the RPC
 * networking.set_my_tags): keep the two in sync.
 *   - kinds: interest (I care about it), offer (I can provide it), seek (I am looking for it);
 *   - at most MAX_TAGS_PER_KIND tags per kind (NW010);
 *   - one tag cannot be both an offer and a seek (NW011); interest + offer or interest + seek is fine;
 *   - archived tags stay where they are but cannot be newly picked (NW009).
 */

import type { TagKind } from "@/lib/supabase/types";

export const TAG_KINDS = ["interest", "offer", "seek"] as const satisfies readonly TagKind[];

export const MAX_TAGS_PER_KIND = 10;

/**
 * The words for each kind, one place so every screen says the same thing (NET-03-4).
 *  - `title`: heading of the picker, first person ("I offer").
 *  - `group`: heading of a list about anyone ("Offers"): chips on profiles and cards, the directory filter.
 *  - `noun`: one tag of this kind; screen readers hear it after the tag name ("Payments, offer").
 *  - `list`: where a tag goes, for the "added to ..." announcement of the picker.
 * Kinds are told apart by these words and by their icons (components/interests/tag-kind.tsx), never by colour.
 */
export const TAG_KIND_LABELS: Record<TagKind, { title: string; description: string; group: string; noun: string; list: string }> = {
  interest: {
    title: "Interests",
    description: "Topics and industries you care about.",
    group: "Interests",
    noun: "interest",
    list: "your interests",
  },
  offer: {
    title: "I offer",
    description: "What you can provide: products, services, expertise.",
    group: "Offers",
    noun: "offer",
    list: "what you offer",
  },
  seek: {
    title: "I'm looking for",
    description: "What you want to find at this event.",
    group: "Looking for",
    noun: "looking for",
    list: "what you look for",
  },
};

/** Tag ids per kind for one attendee. */
export type TagSelection = Record<TagKind, string[]>;

/** What the rules need to know about a tag. */
export type PickableTag = { id: string; archived: boolean };

export type TagPickProblem =
  | { code: "unknown_tag"; kind: TagKind; tagId: string }
  | { code: "archived"; kind: TagKind; tagId: string }
  | { code: "offer_and_seek"; tagId: string }
  | { code: "too_many"; kind: TagKind; count: number };

export function emptySelection(): TagSelection {
  return { interest: [], offer: [], seek: [] };
}

/** Removes duplicate ids per kind, keeping the first occurrence. */
export function normalizeSelection(selection: Partial<Record<TagKind, readonly string[]>>): TagSelection {
  const out = emptySelection();
  for (const kind of TAG_KINDS) out[kind] = [...new Set(selection[kind] ?? [])];
  return out;
}

/** Builds a selection from networking.attendee_tags rows. */
export function selectionFromRows(rows: readonly { tag_id: string; kind: TagKind }[]): TagSelection {
  const out = emptySelection();
  for (const row of rows) if (!out[row.kind].includes(row.tag_id)) out[row.kind].push(row.tag_id);
  return out;
}

export function hasTag(selection: TagSelection, kind: TagKind, tagId: string): boolean {
  return selection[kind].includes(tagId);
}

/** The kind that may not share a tag with `kind` (offer <-> seek), or null for interests. */
export function conflictingKind(kind: TagKind): TagKind | null {
  if (kind === "offer") return "seek";
  if (kind === "seek") return "offer";
  return null;
}

/**
 * Why `tagId` cannot be added to `kind` right now, or null when it can (or is already there).
 * Removing a tag is always allowed.
 */
export function pickProblem(
  selection: TagSelection,
  kind: TagKind,
  tag: PickableTag,
): TagPickProblem | null {
  if (hasTag(selection, kind, tag.id)) return null;
  if (tag.archived) return { code: "archived", kind, tagId: tag.id };
  const other = conflictingKind(kind);
  if (other && hasTag(selection, other, tag.id)) return { code: "offer_and_seek", tagId: tag.id };
  if (selection[kind].length >= MAX_TAGS_PER_KIND) {
    return { code: "too_many", kind, count: selection[kind].length + 1 };
  }
  return null;
}

/**
 * Toggles a tag in one kind. Returns the new selection, or the unchanged selection and the
 * problem when the tag cannot be added. Never mutates the input.
 */
export function toggleTag(
  selection: TagSelection,
  kind: TagKind,
  tag: PickableTag,
): { selection: TagSelection; problem: TagPickProblem | null } {
  if (hasTag(selection, kind, tag.id)) {
    return { selection: { ...selection, [kind]: selection[kind].filter((id) => id !== tag.id) }, problem: null };
  }
  const problem = pickProblem(selection, kind, tag);
  if (problem) return { selection, problem };
  return { selection: { ...selection, [kind]: [...selection[kind], tag.id] }, problem: null };
}

/**
 * Checks a complete new selection against the event's tags and the attendee's current selection
 * (archived tags may stay only where they already were). Returns every problem found; [] = valid.
 */
export function checkTagSelection(
  next: TagSelection,
  context: { tags: readonly PickableTag[]; current?: TagSelection },
): TagPickProblem[] {
  const byId = new Map(context.tags.map((t) => [t.id, t]));
  const current = context.current ?? emptySelection();
  const problems: TagPickProblem[] = [];
  const selection = normalizeSelection(next);

  for (const kind of TAG_KINDS) {
    for (const tagId of selection[kind]) {
      const tag = byId.get(tagId);
      if (!tag) problems.push({ code: "unknown_tag", kind, tagId });
      else if (tag.archived && !hasTag(current, kind, tagId)) problems.push({ code: "archived", kind, tagId });
    }
    if (selection[kind].length > MAX_TAGS_PER_KIND) {
      problems.push({ code: "too_many", kind, count: selection[kind].length });
    }
  }

  const seeks = new Set(selection.seek);
  for (const tagId of selection.offer) {
    if (seeks.has(tagId)) problems.push({ code: "offer_and_seek", tagId });
  }
  return problems;
}

const KIND_NOUN: Record<TagKind, string> = { interest: "interests", offer: "offers", seek: "things you look for" };

/** User-facing message for a problem. `tagName` makes it specific when known. */
export function tagPickMessage(problem: TagPickProblem, tagName?: string): string {
  const name = tagName ? `"${tagName}"` : "This tag";
  switch (problem.code) {
    case "unknown_tag":
      return "One of the tags no longer exists. Refresh the page and try again.";
    case "archived":
      return `${name} is archived and can no longer be picked.`;
    case "offer_and_seek":
      return `${name} can be something you offer or something you look for, not both.`;
    case "too_many":
      return `You can pick at most ${MAX_TAGS_PER_KIND} ${KIND_NOUN[problem.kind]}. Remove one first.`;
  }
}

/** Ids added and removed per kind between two selections (for showing what changed). */
export function diffSelection(
  current: TagSelection,
  next: TagSelection,
): { added: { kind: TagKind; tagId: string }[]; removed: { kind: TagKind; tagId: string }[] } {
  const added: { kind: TagKind; tagId: string }[] = [];
  const removed: { kind: TagKind; tagId: string }[] = [];
  for (const kind of TAG_KINDS) {
    for (const tagId of next[kind]) if (!current[kind].includes(tagId)) added.push({ kind, tagId });
    for (const tagId of current[kind]) if (!next[kind].includes(tagId)) removed.push({ kind, tagId });
  }
  return { added, removed };
}

/**
 * Directory filter: keeps people who have `tagId` (in `kind`, or in any kind when kind is null).
 * No tag = no filtering.
 */
export function filterByTag<T extends { tags: TagSelection }>(
  people: readonly T[],
  filter: { tagId: string | null; kind: TagKind | null },
): T[] {
  const { tagId, kind } = filter;
  if (!tagId) {
    if (!kind) return [...people];
    return people.filter((p) => p.tags[kind].length > 0);
  }
  const kinds = kind ? [kind] : TAG_KINDS;
  return people.filter((p) => kinds.some((k) => p.tags[k].includes(tagId)));
}

// ---------------------------------------------------------------------------------------------
// Organizer side: names and ordering
// ---------------------------------------------------------------------------------------------

export const TAG_NAME_MAX = 100;

/** Same normalization as the database trigger: trim and collapse inner whitespace. */
export function normalizeTagName(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

/** "Fintech moved up." for the toast after a reorder, so a screen reader hears that it worked. */
export function movedMessage(
  items: readonly { id: string; name: string }[] | null,
  id: string,
  direction: "up" | "down",
): string {
  const name = items?.find((item) => item.id === id)?.name;
  return name ? `${name} moved ${direction}.` : `Moved ${direction}.`;
}

/**
 * True when `name` is already used by another item (case-insensitive, after normalization).
 * Tag names are unique within the event; category names too.
 */
export function isNameTaken(
  name: string,
  existing: readonly { id: string; name: string }[],
  exceptId?: string,
): boolean {
  const key = normalizeTagName(name).toLowerCase();
  return existing.some((e) => e.id !== exceptId && normalizeTagName(e.name).toLowerCase() === key);
}

/** Items in display order: sort_order, then name. */
export function sortByOrder<T extends { sort_order: number; name: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
}

/**
 * Moves one item up or down among its siblings and renumbers them 1..n.
 * Returns only the items whose sort_order changes ([] when the move is not possible).
 */
export function moveInOrder<T extends { id: string; sort_order: number; name: string }>(
  items: readonly T[],
  id: string,
  direction: "up" | "down",
): { id: string; sort_order: number }[] {
  const ordered = sortByOrder(items);
  const index = ordered.findIndex((i) => i.id === id);
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= ordered.length) return [];
  [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
  return ordered
    .map((item, i) => ({ id: item.id, sort_order: i + 1, before: item.sort_order }))
    .filter((u) => u.sort_order !== u.before)
    .map(({ id: itemId, sort_order }) => ({ id: itemId, sort_order }));
}

/** sort_order for a new item appended at the end. */
export function nextSortOrder(items: readonly { sort_order: number }[]): number {
  return items.reduce((max, i) => Math.max(max, i.sort_order), 0) + 1;
}
