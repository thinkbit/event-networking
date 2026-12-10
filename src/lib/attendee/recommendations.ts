import { loadTaxonomy } from "@/lib/attendee/directory";
import {
  buildRecommendations,
  buildSavedList,
  recommendationParamsSchema,
  type CandidateRow,
  type RecommendedPerson,
} from "@/lib/domain/recommendations";
import type { GroupRule, MatchAttendee } from "@/lib/domain/matching";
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

/** The caller, their group rules and the tag names of the event, all read under RLS. */
async function loadContext(input: { eventId: string; attendeeId: string }) {
  // safeParse, not parse: a ZodError message would repeat the rejected value in an error page.
  const params = recommendationParamsSchema.pick({ eventId: true }).safeParse({ eventId: input.eventId });
  if (!params.success) throw new Error(LOAD_ERROR);
  const { eventId } = params.data;
  const supabase = await createClient();

  // The caller's own entry comes from attendee_directory (always visible to themself); the database
  // derives "me" for the candidate lists from the session, never from this argument.
  const [me, myTags, rules, taxonomy] = await Promise.all([
    supabase.from("attendee_directory").select("id, name, group_id").eq("id", input.attendeeId).eq("event_id", eventId).maybeSingle(),
    supabase.from("attendee_tags").select("tag_id, kind").eq("attendee_id", input.attendeeId).eq("event_id", eventId),
    supabase.from("group_rules").select("from_group_id, to_group_id").eq("event_id", eventId),
    loadTaxonomy(eventId),
  ]);
  if (me.error || myTags.error || rules.error || !me.data) throw new Error(LOAD_ERROR);

  const tags: Record<TagKind, string[]> = { interest: [], offer: [], seek: [] };
  for (const row of myTags.data ?? []) tags[row.kind].push(row.tag_id);

  const self: MatchAttendee = { id: me.data.id, name: me.data.name, groupId: me.data.group_id, tags };
  const groupRules: GroupRule[] = (rules.data ?? []).map((r) => ({ fromGroupId: r.from_group_id, toGroupId: r.to_group_id }));
  const tagNames = new Map(taxonomy.tags.map((t) => [t.id, t.name]));
  return {
    eventId,
    self,
    groupRules,
    hasNoTags: tags.interest.length + tags.offer.length + tags.seek.length === 0,
    tagName: (id: string) => tagNames.get(id),
    groupNames: new Map(taxonomy.groups.map((g) => [g.id, g.name])),
  };
}

/** Reads a candidate RPC 1000 rows at a time. */
async function fetchCandidates(rpc: "recommendation_candidates" | "saved_people", eventId: string): Promise<CandidateRow[]> {
  const supabase = await createClient();
  const rows: CandidateRow[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data, error } = await supabase.rpc(rpc, { p_event: eventId }).range(i * PAGE, (i + 1) * PAGE - 1);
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
  const [rows, skipped] = await Promise.all([
    fetchCandidates("recommendation_candidates", ctx.eventId),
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
    people: buildRecommendations(ctx.self, rows, ctx.groupRules, ctx.tagName),
    skippedCount: skipped.count ?? 0,
    groupNames: ctx.groupNames,
  };
}

/** The attendee's saved people that may still be shown, with the reasons they match. */
export async function loadSaved(input: { eventId: string; attendeeId: string }): Promise<SavedData> {
  const ctx = await loadContext(input);
  const rows = await fetchCandidates("saved_people", ctx.eventId);
  return { people: buildSavedList(ctx.self, rows, ctx.groupRules, ctx.tagName), groupNames: ctx.groupNames };
}
