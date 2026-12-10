import { loadTaxonomy } from "@/lib/attendee/directory";
import {
  buildRecommendations,
  recommendationParamsSchema,
  type CandidateRow,
  type RecommendedPerson,
} from "@/lib/domain/recommendations";
import type { GroupRule, MatchAttendee } from "@/lib/domain/matching";
import { createClient } from "@/lib/supabase/server";
import type { TagKind } from "@/lib/supabase/types";

/**
 * "Recommended for you" (NET-04-1). Server-only. Who may appear is decided by the database:
 * networking.recommendation_candidates() returns only people the signed-in attendee may see (joined,
 * not themself, not hidden, not blocked, group pair allowed). This function ranks them with
 * scoreMatch() and keeps the top 20; it never reads other attendees from the `attendees` table.
 */

export type RecommendationsData = {
  /** True when the attendee has picked no interests, offers or looking-for tags yet. */
  hasNoTags: boolean;
  people: RecommendedPerson[];
  groupNames: Map<string, string>;
  tagNames: Map<string, string>;
};

const PAGE = 1000; // PostgREST returns at most 1000 rows per request
const MAX_PAGES = 20;

/**
 * Loads the ranked list for `attendeeId` (the caller's own joined row in `eventId`). Input is
 * validated with zod. The caller's own entry is read from attendee_directory (always visible to
 * themself); the database derives "me" for the candidate list from the session, never from this argument.
 */
export async function loadRecommendations(input: { eventId: string; attendeeId: string }): Promise<RecommendationsData> {
  const { eventId } = recommendationParamsSchema.pick({ eventId: true }).parse({ eventId: input.eventId });
  const supabase = await createClient();

  const [me, myTags, rules, taxonomy] = await Promise.all([
    supabase.from("attendee_directory").select("id, name, group_id").eq("id", input.attendeeId).eq("event_id", eventId).maybeSingle(),
    supabase.from("attendee_tags").select("tag_id, kind").eq("attendee_id", input.attendeeId).eq("event_id", eventId),
    supabase.from("group_rules").select("from_group_id, to_group_id").eq("event_id", eventId),
    loadTaxonomy(eventId),
  ]);
  if (me.error || myTags.error || rules.error || !me.data) throw new Error("Could not load your recommendations.");

  const rows: CandidateRow[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data, error } = await supabase
      .rpc("recommendation_candidates", { p_event: eventId })
      .range(i * PAGE, (i + 1) * PAGE - 1);
    if (error) throw new Error("Could not load your recommendations.");
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }

  const tags: Record<TagKind, string[]> = { interest: [], offer: [], seek: [] };
  for (const row of myTags.data ?? []) tags[row.kind].push(row.tag_id);

  const self: MatchAttendee = { id: me.data.id, name: me.data.name, groupId: me.data.group_id, tags };
  const groupRules: GroupRule[] = (rules.data ?? []).map((r) => ({ fromGroupId: r.from_group_id, toGroupId: r.to_group_id }));
  const tagNames = new Map(taxonomy.tags.map((t) => [t.id, t.name]));

  return {
    hasNoTags: tags.interest.length + tags.offer.length + tags.seek.length === 0,
    people: buildRecommendations(self, rows, groupRules, (id) => tagNames.get(id)),
    groupNames: new Map(taxonomy.groups.map((g) => [g.id, g.name])),
    tagNames,
  };
}
