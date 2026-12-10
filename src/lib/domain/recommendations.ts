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

/** One row of networking.recommendation_candidates(). */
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
