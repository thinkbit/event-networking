import { loadTaxonomy } from "@/lib/attendee/directory";
import { readWeights, weightsToPoints } from "@/lib/domain/matchmaking-settings";
import {
  buildRecommendationsWithFeatured,
  buildSavedList,
  recommendationParamsSchema,
  type CandidateRow,
  type RecommendedPerson,
} from "@/lib/domain/recommendations";
import type { GroupRule, MatchAttendee, MatchWeights } from "@/lib/domain/matching";
import { createClient } from "@/lib/supabase/server";
import type { TagKind } from "@/lib/supabase/types";

/**
 * "Recommended for you" and the Saved list (NET-04). Server-only. Who may appear is decided by the
 * database: networking.recommendation_candidates() and networking.saved_people() return only people
 * the signed-in attendee may see (joined, not themself, not hidden, not blocked, group pair
 * allowed). Everything is read fresh on each request (no caching), so a changed profile, tag, save
 * or skip shows on the next page load. Other attendees are never read from the `attendees` table.
 */

export type RecommendationsData = {
  /** True when the attendee has picked no interests, offers or looking-for tags yet. */
  hasNoTags: boolean;
  people: RecommendedPerson[];
  /** How many people this attendee skipped (they can bring them back). */
  skippedCount: number;
  groupNames: Map<string, string>;
};

export type SavedData = {
  people: RecommendedPerson[];
  groupNames: Map<string, string>;
};

const PAGE = 1000; // PostgREST returns at most 1000 rows per request
const MAX_PAGES = 20;
const LOAD_ERROR = "Could not load your recommendations.";

/**
 * `attendeeId`, their group rules, the organizer's weights and the tag names of the event, all read
 * under RLS. Used for the signed-in attendee's own lists and, by the organizer preview
 * (src/lib/organizer/matchmaking.ts), for the attendee being previewed.
 */
export async function loadContext(input: { eventId: string; attendeeId: string }) {
  // safeParse, not parse: a ZodError message would repeat the rejected value in an error page.
  const params = recommendationParamsSchema.pick({ eventId: true }).safeParse({ eventId: input.eventId });
  if (!params.success) throw new Error(LOAD_ERROR);
  const { eventId } = params.data;
  const supabase = await createClient();

  // The caller's own entry comes from attendee_directory (always visible to themself); the database
  // derives "me" for the candidate lists from the session, never from this argument.
  const [me, myTags, rules, settings, taxonomy] = await Promise.all([
    supabase.from("attendee_directory").select("id, name, group_id").eq("id", input.attendeeId).eq("event_id", eventId).maybeSingle(),
    supabase.from("attendee_tags").select("tag_id, kind").eq("attendee_id", input.attendeeId).eq("event_id", eventId),
    supabase.from("group_rules").select("from_group_id, to_group_id").eq("event_id", eventId),
    // Weights the organizers set (NET-04-5). No row = the defaults. Attendees of the event may read it.
    supabase
      .from("matchmaking_settings")
      .select("weight_shared_interest, weight_offer_meets_seek, weight_group_pair")
      .eq("event_id", eventId)
      .maybeSingle(),
    loadTaxonomy(eventId),
  ]);
  if (me.error || myTags.error || rules.error || settings.error || !me.data) throw new Error(LOAD_ERROR);

  const tags: Record<TagKind, string[]> = { interest: [], offer: [], seek: [] };
  for (const row of myTags.data ?? []) tags[row.kind].push(row.tag_id);

  const organizerWeights = readWeights(settings.data);
  const self: MatchAttendee = { id: me.data.id, name: me.data.name, groupId: me.data.group_id, tags };
  const groupRules: GroupRule[] = (rules.data ?? []).map((r) => ({ fromGroupId: r.from_group_id, toGroupId: r.to_group_id }));
  const tagNames = new Map(taxonomy.tags.map((t) => [t.id, t.name]));
  return {
    eventId,
    self,
    groupRules,
    organizerWeights,
    weights: weightsToPoints(organizerWeights) as MatchWeights,
    hasNoTags: tags.interest.length + tags.offer.length + tags.seek.length === 0,
    tagName: (id: string) => tagNames.get(id),
    groupNames: new Map(taxonomy.groups.map((g) => [g.id, g.name])),
  };
}

/** Reads a candidate RPC 1000 rows at a time. The two preview functions also take the attendee to preview. */
export async function fetchCandidates(
  rpc: "recommendation_candidates" | "saved_people" | "featured_people",
  eventId: string,
): Promise<CandidateRow[]>;
export async function fetchCandidates(
  rpc: "preview_recommendation_candidates" | "preview_featured_people",
  eventId: string,
  attendeeId: string,
): Promise<CandidateRow[]>;
export async function fetchCandidates(rpc: string, eventId: string, attendeeId?: string): Promise<CandidateRow[]> {
  const supabase = await createClient();
  const rows: CandidateRow[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const query =
      attendeeId === undefined
        ? supabase.rpc(rpc as "recommendation_candidates", { p_event: eventId })
        : supabase.rpc(rpc as "preview_recommendation_candidates", { p_event: eventId, p_attendee: attendeeId });
    const { data, error } = await query.range(i * PAGE, (i + 1) * PAGE - 1);
    if (error) throw new Error(LOAD_ERROR);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

/**
 * The ranked top 20 for `attendeeId` (the caller's own joined row in `eventId`), without people
 * they saved or skipped. Input is validated with zod.
 */
export async function loadRecommendations(input: { eventId: string; attendeeId: string }): Promise<RecommendationsData> {
  const ctx = await loadContext(input);
  const supabase = await createClient();
  const [rows, featured, skipped] = await Promise.all([
    fetchCandidates("recommendation_candidates", ctx.eventId),
    fetchCandidates("featured_people", ctx.eventId),
    // recommendation_actions is private: RLS returns only the caller's own rows.
    supabase
      .from("recommendation_actions")
      .select("other_attendee_id", { count: "exact", head: true })
      .eq("event_id", ctx.eventId)
      .eq("attendee_id", input.attendeeId)
      .eq("action", "skipped"),
  ]);
  if (skipped.error) throw new Error(LOAD_ERROR);

  return {
    hasNoTags: ctx.hasNoTags,
    // The organizers' weights rank the matches; people pinned to the caller's group come first.
    people: buildRecommendationsWithFeatured(ctx.self, rows, featured, ctx.groupRules, ctx.tagName, { weights: ctx.weights }),
    skippedCount: skipped.count ?? 0,
    groupNames: ctx.groupNames,
  };
}

/** The attendee's saved people that may still be shown, with the reasons they match. */
export async function loadSaved(input: { eventId: string; attendeeId: string }): Promise<SavedData> {
  const ctx = await loadContext(input);
  const rows = await fetchCandidates("saved_people", ctx.eventId);
  return { people: buildSavedList(ctx.self, rows, ctx.groupRules, ctx.tagName, ctx.weights), groupNames: ctx.groupNames };
}
