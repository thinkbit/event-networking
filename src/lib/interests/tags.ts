import { sortByOrder, type TagSelection, selectionFromRows } from "@/lib/domain/tags";
import { createClient } from "@/lib/supabase/server";
import type { TagKind } from "@/lib/supabase/types";

export type TagView = { id: string; name: string; sortOrder: number; archived: boolean; categoryId: string };
export type CategoryView = { id: string; name: string; sortOrder: number; tags: TagView[] };

/**
 * The event's tag categories with their tags (archived included), in display order.
 * RLS: organizers of the event and its joined attendees can read them.
 */
export async function loadEventTags(eventId: string): Promise<{ categories: CategoryView[]; error: boolean }> {
  const supabase = await createClient();
  const [{ data: categories, error: catError }, { data: tags, error: tagError }] = await Promise.all([
    supabase.from("tag_categories").select("id, name, sort_order").eq("event_id", eventId),
    supabase.from("tags").select("id, category_id, name, sort_order, archived_at").eq("event_id", eventId),
  ]);
  if (catError || tagError) return { categories: [], error: true };

  const result = sortByOrder(categories ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    sortOrder: c.sort_order,
    tags: sortByOrder((tags ?? []).filter((t) => t.category_id === c.id)).map((t) => ({
      id: t.id,
      name: t.name,
      sortOrder: t.sort_order,
      archived: t.archived_at !== null,
      categoryId: t.category_id,
    })),
  }));
  return { categories: result, error: false };
}

/** One attendee's tags (own row, or a visible attendee per RLS). */
export async function loadAttendeeTags(attendeeId: string): Promise<TagSelection> {
  const supabase = await createClient();
  const { data } = await supabase.from("attendee_tags").select("tag_id, kind").eq("attendee_id", attendeeId);
  return selectionFromRows(data ?? []);
}

/** Tags of every attendee in the event that the caller may see (RLS: can_see_attendee). */
export async function loadEventAttendeeTags(eventId: string): Promise<Map<string, TagSelection>> {
  const supabase = await createClient();
  const { data } = await supabase.from("attendee_tags").select("attendee_id, tag_id, kind").eq("event_id", eventId);
  const grouped = new Map<string, { tag_id: string; kind: TagKind }[]>();
  for (const row of data ?? []) {
    const list = grouped.get(row.attendee_id) ?? [];
    list.push(row);
    grouped.set(row.attendee_id, list);
  }
  return new Map([...grouped].map(([id, list]) => [id, selectionFromRows(list)]));
}
