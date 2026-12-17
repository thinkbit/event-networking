import { fetchCandidates, loadContext } from "@/lib/attendee/recommendations";
import { readWeights, previewInput, type OrganizerWeights } from "@/lib/domain/matchmaking-settings";
import { buildRecommendationsWithFeatured, type RecommendedPerson } from "@/lib/domain/recommendations";
import { createClient } from "@/lib/supabase/server";

/**
 * Organizer side of matchmaking (NET-04-5). Server-only; every caller sits behind requireOrganizer().
 * Reads go through RLS: weights and pins are readable by any organizer of the event, written only by
 * owners and admins. Attendees are read from `attendee_directory` (no email, user id or badge code) and
 * the preview uses the preview_* functions, which check that the caller organizes the event.
 */

const LOAD_ERROR = "Could not load the matchmaking settings.";
const PREVIEW_ERROR = "Could not load this preview.";

export type MatchmakingPin = {
  id: string;
  attendeeId: string;
  attendeeName: string;
  groupId: string;
  groupName: string;
};

export type PinChoice = { id: string; name: string; company: string | null; groupName: string | null };

export type MatchmakingAdminData = {
  /** True for owners and admins of the event's organization (the database enforces it; this only shapes the page). */
  canEdit: boolean;
  weights: OrganizerWeights;
  pins: MatchmakingPin[];
  groups: { id: string; name: string }[];
  /** Joined attendees to pick from, by name (at most CHOICE_LIMIT). */
  people: PinChoice[];
  peopleTruncated: boolean;
};

export const CHOICE_LIMIT = 500;

/** Whether `userId` holds the owner or admin role in the organization that owns `eventId`. */
export async function canEditMatchmaking(userId: string, eventId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data: event } = await supabase.from("events").select("org_id").eq("id", eventId).maybeSingle();
  if (!event) return false;
  const { data: roles } = await supabase.from("org_roles").select("role").eq("org_id", event.org_id).eq("profile_id", userId);
  return (roles ?? []).some((r) => r.role === "owner" || r.role === "admin");
}

/** Weights, pins, groups and the people one can pin, for /organize/matchmaking. */
export async function loadMatchmakingAdmin(input: { eventId: string; userId: string }): Promise<MatchmakingAdminData> {
  const supabase = await createClient();
  const { eventId } = input;
  const [canEdit, settings, pins, groups, people] = await Promise.all([
    canEditMatchmaking(input.userId, eventId),
    supabase
      .from("matchmaking_settings")
      .select("weight_shared_interest, weight_offer_meets_seek, weight_group_pair")
      .eq("event_id", eventId)
      .maybeSingle(),
    supabase.from("matchmaking_pins").select("id, attendee_id, to_group_id").eq("event_id", eventId).order("created_at"),
    supabase.from("attendee_groups").select("id, name").eq("event_id", eventId).order("name"),
    supabase.from("attendee_directory").select("id, name, company, group_id").eq("event_id", eventId).order("name").limit(CHOICE_LIMIT + 1),
  ]);
  if (settings.error || pins.error || groups.error || people.error) throw new Error(LOAD_ERROR);

  const groupName = new Map((groups.data ?? []).map((g) => [g.id, g.name]));
  const personRows = people.data ?? [];
  const personName = new Map(personRows.map((p) => [p.id, p.name]));

  return {
    canEdit,
    weights: readWeights(settings.data),
    pins: (pins.data ?? []).map((pin) => ({
      id: pin.id,
      attendeeId: pin.attendee_id,
      attendeeName: personName.get(pin.attendee_id) ?? "Attendee",
      groupId: pin.to_group_id,
      groupName: groupName.get(pin.to_group_id) ?? "Group",
    })),
    groups: groups.data ?? [],
    people: personRows.slice(0, CHOICE_LIMIT).map((p) => ({
      id: p.id,
      name: p.name,
      company: p.company,
      groupName: p.group_id ? (groupName.get(p.group_id) ?? null) : null,
    })),
    peopleTruncated: personRows.length > CHOICE_LIMIT,
  };
}

/** Escapes the characters LIKE treats as wildcards, so a search for "50%" finds "50%" only. */
export function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Up to 20 attendees of the event whose name contains `term` (the preview's search). */
export async function searchAttendees(input: { eventId: string; term: string }): Promise<{ id: string; name: string; company: string | null }[]> {
  const term = input.term.trim().slice(0, 100);
  const supabase = await createClient();
  let query = supabase.from("attendee_directory").select("id, name, company").eq("event_id", input.eventId);
  if (term) query = query.ilike("name", likePattern(term));
  const { data, error } = await query.order("name").limit(20);
  if (error) throw new Error(LOAD_ERROR);
  return data ?? [];
}

export type PreviewData = {
  attendee: { id: string; name: string; groupName: string | null; hasNoTags: boolean };
  people: RecommendedPerson[];
  groupNames: Map<string, string>;
  /** The weights that ranked the list. */
  weights: OrganizerWeights;
};

/**
 * What `attendeeId` is offered in /recommendations, ranked with the event's weights and with the
 * organizers' pins on top, WITHOUT that attendee's private blocks, saves and skips. The caller is
 * checked by the database (can_manage_event); a bad id gives a fixed message, never the input.
 */
export async function loadPreview(input: { eventId: string; attendeeId: string }): Promise<PreviewData> {
  const parsed = previewInput.safeParse(input);
  if (!parsed.success) throw new Error(PREVIEW_ERROR);
  const { eventId, attendeeId } = parsed.data;

  const ctx = await loadContext({ eventId, attendeeId });
  const [rows, featured] = await Promise.all([
    fetchCandidates("preview_recommendation_candidates", eventId, attendeeId),
    fetchCandidates("preview_featured_people", eventId, attendeeId),
  ]);
  const people = buildRecommendationsWithFeatured(ctx.self, rows, featured, ctx.groupRules, ctx.tagName, { weights: ctx.weights });
  return {
    attendee: {
      id: ctx.self.id,
      name: ctx.self.name ?? "Attendee",
      groupName: ctx.self.groupId ? (ctx.groupNames.get(ctx.self.groupId) ?? null) : null,
      hasNoTags: ctx.hasNoTags,
    },
    people,
    groupNames: ctx.groupNames,
    weights: ctx.organizerWeights,
  };
}
