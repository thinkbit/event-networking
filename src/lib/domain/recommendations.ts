/**
 * Recommended people (NET-04-1). Pure functions, no I/O.
 *
 * WHO may be recommended is decided by the database: networking.recommendation_candidates() returns
 * only joined people the caller may see (not themself, not hidden, not blocked, groups allowed to
 * meet). This file turns those rows into the ranked list the page shows, with the reasons in plain
 * words, using the scoring rules in matching.ts.
 */
import { z } from "zod";

import {
  describeReason,
  rankRecommendations,
  RECOMMENDATION_LIMIT,
  scoreMatch,
  type GroupRule,
  type MatchAttendee,
  type MatchWeights,
} from "@/lib/domain/matching";

/** Input of the server function that loads the list. Validated on the server before any query. */
export const recommendationParamsSchema = z.object({
  eventId: z.uuid(),
  limit: z.number().int().min(1).max(RECOMMENDATION_LIMIT).default(RECOMMENDATION_LIMIT),
});

export type RecommendationParams = z.infer<typeof recommendationParamsSchema>;

/**
 * Input of the skip / save / unsave server actions (NET-04-2). `save` and `skip` store a row in
 * networking.recommendation_actions (one per attendee and person: the latest choice wins); `unsave`
 * deletes the caller's save and `unskip` (the Undo of a skip) deletes the caller's skip. Validated on the server; the database re-checks who may be acted on.
 */
export const recommendationActionSchema = z.object({
  eventId: z.uuid(),
  otherId: z.uuid(),
  action: z.enum(["save", "skip", "unsave", "unskip"]),
});

export type RecommendationActionInput = z.infer<typeof recommendationActionSchema>;

/** Value stored in recommendation_actions.action for a server action. */
export function storedAction(action: "save" | "skip"): "saved" | "skipped" {
  return action === "save" ? "saved" : "skipped";
}

/** Value of p_action of networking.set_recommendation_action() for a server action. */
export function rpcAction(action: RecommendationActionInput["action"]): "saved" | "skipped" | "unsaved" | "unskipped" {
  switch (action) {
    case "save":
      return "saved";
    case "skip":
      return "skipped";
    case "unsave":
      return "unsaved";
    case "unskip":
      return "unskipped";
  }
}

/** What to add to get matches: shown when an attendee has picked no tags. */
export const TAGS_TO_ADD = [
  { kind: "interest", title: "Interests", help: "topics you care about, to meet people who share them" },
  { kind: "offer", title: "What you offer", help: "what you can provide, so people who look for it find you" },
  { kind: "seek", title: "What you look for", help: "what you need, so people who offer it find you" },
] as const;

/** One row of networking.recommendation_candidates() and networking.saved_people(). */
export type CandidateRow = {
  attendee_id: string;
  name: string;
  company: string | null;
  job_title: string | null;
  photo_path: string | null;
  group_id: string | null;
  interest_ids: string[] | null;
  offer_ids: string[] | null;
  seek_ids: string[] | null;
};

/** One person on the Recommended for you list. */
export type RecommendedPerson = {
  id: string;
  name: string;
  company: string | null;
  jobTitle: string | null;
  photoPath: string | null;
  groupId: string | null;
  score: number;
  /** Plain-words reasons, e.g. "Offers Cloud hosting, which you look for". */
  reasons: string[];
  /** True when the organizers pinned this person to the viewer's group (NET-04-5). Shown with a "Featured" label. */
  featured?: boolean;
};

export function candidateToMatchAttendee(row: CandidateRow): MatchAttendee {
  return {
    id: row.attendee_id,
    name: row.name,
    groupId: row.group_id,
    tags: { interest: row.interest_ids ?? [], offer: row.offer_ids ?? [], seek: row.seek_ids ?? [] },
  };
}

/**
 * Ranks the database's candidates for `me` and keeps the top `limit` (default 20). The score is
 * recomputed here with scoreMatch(), so the group rules, blocks and visibility the database already
 * applied are checked a second time for groups, and nobody with a score of 0 is ever shown.
 * `tagName` turns a tag id into its name; an unknown id is shown as "a tag" instead of leaking an id.
 */
export function buildRecommendations(
  me: MatchAttendee,
  rows: readonly CandidateRow[],
  rules: readonly GroupRule[],
  tagName: (id: string) => string | undefined,
  options: { limit?: number; weights?: Partial<MatchWeights> } = {},
): RecommendedPerson[] {
  const byId = new Map(rows.map((row) => [row.attendee_id, row]));
  const name = (id: string) => tagName(id) ?? "a tag";

  return rankRecommendations(me, rows.map(candidateToMatchAttendee), rules, {
    limit: options.limit ?? RECOMMENDATION_LIMIT,
    weights: options.weights,
  }).flatMap((r) => {
    const row = byId.get(r.attendee.id);
    if (!row) return [];
    return [
      {
        id: row.attendee_id,
        name: row.name,
        company: row.company,
        jobTitle: row.job_title,
        photoPath: row.photo_path,
        groupId: row.group_id,
        score: r.score,
        reasons: r.reasons.map((reason) => describeReason(reason, name)),
      },
    ];
  });
}

/**
 * The Saved list (NET-04-2): every saved person the database still allows to show, each with the
 * reasons they match. Unlike buildRecommendations() nobody is dropped for a score of 0: you saved
 * them on purpose, so they stay (with no reasons, if tags changed since). Best match first, equal
 * scores by name, then id.
 */
export function buildSavedList(
  me: MatchAttendee,
  rows: readonly CandidateRow[],
  rules: readonly GroupRule[],
  tagName: (id: string) => string | undefined,
  weights?: Partial<MatchWeights>,
): RecommendedPerson[] {
  const name = (id: string) => tagName(id) ?? "a tag";
  return rows
    .filter((row) => row.attendee_id !== me.id)
    .map((row) => {
      const { score, reasons } = scoreMatch(me, candidateToMatchAttendee(row), rules, weights);
      return {
        id: row.attendee_id,
        name: row.name,
        company: row.company,
        jobTitle: row.job_title,
        photoPath: row.photo_path,
        groupId: row.group_id,
        score,
        reasons: reasons.map((reason) => describeReason(reason, name)),
      };
    })
    .sort((x, y) => y.score - x.score || x.name.localeCompare(y.name, "en", { sensitivity: "base" }) || (x.id < y.id ? -1 : 1));
}

/**
 * The pinned people for `me` (NET-04-5): rows of networking.featured_people(). Unlike a recommendation
 * they need not match, so nobody is dropped for a score of 0 (a pin is the organizer's choice). Best
 * match first, then by name, then id. They carry `featured: true`.
 */
export function buildFeaturedList(
  me: MatchAttendee,
  rows: readonly CandidateRow[],
  rules: readonly GroupRule[],
  tagName: (id: string) => string | undefined,
  weights?: Partial<MatchWeights>,
): RecommendedPerson[] {
  return buildSavedList(me, rows, rules, tagName, weights).map((person) => ({ ...person, featured: true }));
}

/**
 * Recommended for you with the organizers' pins on top (NET-04-5): featured people first, then the
 * ranked matches (a pinned person is not listed twice), at most `limit` in total (default 20). The
 * weights the organizer set rank the matches; the featured people keep their order.
 */
export function buildRecommendationsWithFeatured(
  me: MatchAttendee,
  candidateRows: readonly CandidateRow[],
  featuredRows: readonly CandidateRow[],
  rules: readonly GroupRule[],
  tagName: (id: string) => string | undefined,
  options: { limit?: number; weights?: Partial<MatchWeights> } = {},
): RecommendedPerson[] {
  const limit = options.limit ?? RECOMMENDATION_LIMIT;
  const featured = buildFeaturedList(me, featuredRows, rules, tagName, options.weights).slice(0, limit);
  const pinned = new Set(featured.map((p) => p.id));
  const ranked = buildRecommendations(me, candidateRows.filter((row) => !pinned.has(row.attendee_id)), rules, tagName, {
    limit: limit - featured.length,
    weights: options.weights,
  });
  return [...featured, ...ranked];
}
