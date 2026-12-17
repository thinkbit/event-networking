/**
 * Rule-based matchmaking (NET-04). Pure functions, no I/O.
 *
 * The database has a boolean twin of "score > 0" (`networking._is_match`), used for the
 * "visible only to matches" setting. Keep the two in sync: a pair matches when the group pair is
 * allowed (either direction) AND they share an interest or one offers what the other seeks.
 */

import type { TagKind } from "@/lib/supabase/types";

/** Tag ids per kind for one attendee (from networking.attendee_tags). */
export type AttendeeTags = Record<TagKind, readonly string[]>;

export type MatchAttendee = {
  id: string;
  groupId: string | null;
  tags: AttendeeTags;
  /** Used only to order equal scores (name, then id). Optional: tests and callers without names fall back to id. */
  name?: string;
};

/** Directional rule from networking.group_rules: fromGroupId may request meetings with toGroupId. */
export type GroupRule = { fromGroupId: string; toGroupId: string };

export type MatchWeights = {
  /** Per tag both attendees marked as an interest. */
  sharedInterest: number;
  /** Per tag one attendee offers and the other seeks (counted for each direction). */
  offerMeetsSeek: number;
  /** Once per pair when the event has group rules and this pair is explicitly allowed. */
  groupPair: number;
};

export const DEFAULT_MATCH_WEIGHTS: Readonly<MatchWeights> = Object.freeze({
  sharedInterest: 10,
  offerMeetsSeek: 20,
  groupPair: 5,
});

export type MatchReason =
  | { kind: "shared_interest"; tagIds: string[] }
  /** `a` offers something `b` seeks. */
  | { kind: "a_offers_b_seeks"; tagIds: string[] }
  /** `b` offers something `a` seeks. */
  | { kind: "b_offers_a_seeks"; tagIds: string[] }
  | { kind: "group_pair" };

export type MatchResult = { score: number; reasons: MatchReason[] };

/**
 * Same rule as networking._group_pair_allowed(): an event without rules allows every pair;
 * otherwise both attendees need a group and the (from, to) pair must be listed.
 */
export function isGroupPairAllowed(
  fromGroupId: string | null,
  toGroupId: string | null,
  rules: readonly GroupRule[],
): boolean {
  if (rules.length === 0) return true;
  if (!fromGroupId || !toGroupId) return false;
  return rules.some((r) => r.fromGroupId === fromGroupId && r.toGroupId === toGroupId);
}

/** True when a meeting between a and b is possible in at least one direction. */
export function canMeet(a: MatchAttendee, b: MatchAttendee, rules: readonly GroupRule[]): boolean {
  return isGroupPairAllowed(a.groupId, b.groupId, rules) || isGroupPairAllowed(b.groupId, a.groupId, rules);
}

function intersect(x: readonly string[], y: readonly string[]): string[] {
  const set = new Set(y);
  return [...new Set(x)].filter((id) => set.has(id)).sort();
}

/** How many people /recommendations shows. */
export const RECOMMENDATION_LIMIT = 20;

/**
 * Scores how useful a meeting between `a` and `b` would be (NET-04). `a` is the viewer.
 * - 0 with no reasons when they are the same person or the group rules forbid both directions.
 * - Otherwise the weighted sum of shared interests, offer->seek complements (both directions) and,
 *   if anything else matched, an explicit group-pair bonus.
 * Deterministic (tag ids are de-duplicated and sorted). scoreMatch(a, b) and scoreMatch(b, a) have
 * the same score; the two offer/seek reasons swap. Without `rules` every group pair may meet.
 */
export function scoreMatch(
  a: MatchAttendee,
  b: MatchAttendee,
  rules: readonly GroupRule[] = [],
  weights: Partial<MatchWeights> = {},
): MatchResult {
  const w = { ...DEFAULT_MATCH_WEIGHTS, ...weights };
  if (a.id === b.id || !canMeet(a, b, rules)) return { score: 0, reasons: [] };

  const reasons: MatchReason[] = [];
  let score = 0;

  const shared = intersect(a.tags.interest, b.tags.interest);
  if (shared.length > 0) {
    reasons.push({ kind: "shared_interest", tagIds: shared });
    score += shared.length * w.sharedInterest;
  }

  const aOffers = intersect(a.tags.offer, b.tags.seek);
  if (aOffers.length > 0) {
    reasons.push({ kind: "a_offers_b_seeks", tagIds: aOffers });
    score += aOffers.length * w.offerMeetsSeek;
  }

  const bOffers = intersect(b.tags.offer, a.tags.seek);
  if (bOffers.length > 0) {
    reasons.push({ kind: "b_offers_a_seeks", tagIds: bOffers });
    score += bOffers.length * w.offerMeetsSeek;
  }

  // The group bonus only ranks real matches; it never makes a pair with nothing in common a match.
  // "Real" means something that still counts: an organizer can set a factor's weight to 0 (NET-04-5),
  // and a pair that only matched through a factor switched off scores 0, bonus or not. With the default
  // weights score > 0 exactly when there is a reason, so nothing changes for them. A group-pair weight
  // of 0 adds no points and is not listed as a reason.
  if (score > 0 && rules.length > 0 && w.groupPair > 0) {
    reasons.push({ kind: "group_pair" });
    score += w.groupPair;
  }

  return { score, reasons };
}

/** Earlier name of scoreMatch(), kept so existing imports keep working. */
export const matchScore = scoreMatch;

const NAME_COLLATOR = new Intl.Collator("en", { sensitivity: "base" });

function compareByNameThenId(x: MatchAttendee, y: MatchAttendee): number {
  return NAME_COLLATOR.compare(x.name ?? "", y.name ?? "") || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
}

export type Recommendation = MatchResult & { attendee: MatchAttendee };

/**
 * Ranks `candidates` for `me`: score > 0 only, highest first. Equal scores are ordered by name (ignoring
 * case and accents), then by id, so the list never reshuffles between reloads.
 * Pass `excludeIds` for skipped/blocked people and existing meetings.
 */
export function rankRecommendations(
  me: MatchAttendee,
  candidates: readonly MatchAttendee[],
  rules: readonly GroupRule[],
  options: { weights?: Partial<MatchWeights>; excludeIds?: Iterable<string>; limit?: number } = {},
): Recommendation[] {
  const excluded = new Set(options.excludeIds ?? []);
  const ranked = candidates
    .filter((c) => c.id !== me.id && !excluded.has(c.id))
    .map((c) => ({ attendee: c, ...scoreMatch(me, c, rules, options.weights) }))
    .filter((r) => r.score > 0)
    .sort((x, y) => y.score - x.score || compareByNameThenId(x.attendee, y.attendee));
  return options.limit === undefined ? ranked : ranked.slice(0, options.limit);
}

/** "A", "A and B", "A, B and C". */
function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Plain-words reason, given a tag-name lookup. `a` is the viewer ("you"). */
export function describeReason(reason: MatchReason, tagName: (id: string) => string): string {
  const names = "tagIds" in reason ? joinNames(reason.tagIds.map(tagName)) : "";
  switch (reason.kind) {
    case "shared_interest":
      return `You are both interested in ${names}`;
    case "a_offers_b_seeks":
      return `Looks for ${names}, which you offer`;
    case "b_offers_a_seeks":
      return `Offers ${names}, which you look for`;
    case "group_pair":
      return "Your attendee groups are meant to meet";
  }
}
