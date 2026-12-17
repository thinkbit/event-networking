import type { DuplicateCounts } from "@/lib/domain/event-duplicate";
import { createClient } from "@/lib/supabase/server";

export type DuplicateSource = { counts: DuplicateCounts; windowDays: string[] };

/**
 * What duplicating `eventId` would copy: counts per table and the meeting-window days (for the date
 * preview). Reads through RLS as the caller; call it only after loadOrganizerEvent() found the event.
 * Server-only.
 */
export async function loadDuplicateSource(eventId: string): Promise<DuplicateSource> {
  const supabase = await createClient();
  const count = (table: "tag_categories" | "attendee_groups" | "group_rules" | "locations") =>
    supabase.from(table).select("id", { count: "exact", head: true }).eq("event_id", eventId);

  const [categories, tags, groups, rules, locations, windows] = await Promise.all([
    count("tag_categories"),
    supabase.from("tags").select("id", { count: "exact", head: true }).eq("event_id", eventId).is("archived_at", null),
    count("attendee_groups"),
    count("group_rules"),
    count("locations"),
    supabase.from("meeting_windows").select("day").eq("event_id", eventId).order("start_at"),
  ]);
  for (const result of [categories, tags, groups, rules, locations, windows]) {
    if (result.error) throw new Error("Could not load the event set-up.");
  }
  const days = (windows.data ?? []).map((w) => w.day);
  return {
    counts: {
      tagCategories: categories.count ?? 0,
      tags: tags.count ?? 0,
      groups: groups.count ?? 0,
      groupRules: rules.count ?? 0,
      locations: locations.count ?? 0,
      windows: days.length,
    },
    windowDays: days,
  };
}
