import { createClient } from "@/lib/supabase/server";
import type { DirectoryEntry } from "@/lib/domain/directory";
import { readStoredLinks, type ProfileLink } from "@/lib/domain/profile-input";
import type { TagKind } from "@/lib/supabase/types";

/**
 * Reads for the people directory (NET-02-2). Everything here goes through RLS as the signed-in
 * user and never exposes email, user id or badge code, nor anything of events the caller has not
 * joined. Server-only.
 * - The list and its search read `directory_listing` (networking.can_list_attendee): visibility and
 *   blocks, and a `hidden` attendee is listed for organizers and themselves only (bug #92).
 * - One profile reads `attendee_directory` (networking.can_see_attendee): people who share a request
 *   or meeting with a hidden attendee can still open them from their agenda, requests or chat.
 */

export type EventGroup = { id: string; name: string };
export type EventTag = { id: string; name: string; categoryId: string; categoryName: string };

export type DirectoryData = {
  entries: DirectoryEntry[];
  groups: EventGroup[];
  tags: EventTag[];
};

const PAGE = 1000; // PostgREST returns at most 1000 rows per request
const MAX_PAGES = 20;

type PageResult<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

/** Reads every row of a query, 1000 at a time. */
async function fetchAll<T>(page: (from: number, to: number) => PageResult<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data, error } = await page(i * PAGE, (i + 1) * PAGE - 1);
    if (error) throw new Error("Could not load the directory.");
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

/** Groups and tags (with their category) of one event; readable by its attendees. */
export async function loadTaxonomy(eventId: string): Promise<{ groups: EventGroup[]; tags: EventTag[] }> {
  const supabase = await createClient();
  const [groups, categories, tags] = await Promise.all([
    supabase.from("attendee_groups").select("id, name").eq("event_id", eventId).order("name"),
    supabase.from("tag_categories").select("id, name, sort_order").eq("event_id", eventId).order("sort_order"),
    supabase.from("tags").select("id, name, category_id, sort_order").eq("event_id", eventId).order("sort_order"),
  ]);
  if (groups.error || categories.error || tags.error) throw new Error("Could not load the event's groups and tags.");

  const categoryOrder = new Map((categories.data ?? []).map((c, index) => [c.id, { name: c.name, index }]));
  return {
    groups: groups.data ?? [],
    tags: [...(tags.data ?? [])]
      .sort(
        (x, y) =>
          (categoryOrder.get(x.category_id)?.index ?? 0) - (categoryOrder.get(y.category_id)?.index ?? 0) ||
          x.sort_order - y.sort_order,
      )
      .map((t) => ({
        id: t.id,
        name: t.name,
        categoryId: t.category_id,
        categoryName: categoryOrder.get(t.category_id)?.name ?? "",
      })),
  };
}

/** Every attendee of the event that the caller may find in the directory, with their tag ids, plus the filter lists. */
export async function loadDirectory(eventId: string): Promise<DirectoryData> {
  const supabase = await createClient();
  const [people, tagRows, taxonomy] = await Promise.all([
    fetchAll((from, to) =>
      supabase
        .from("directory_listing")
        .select("id, name, company, job_title, bio, photo_path, group_id")
        .eq("event_id", eventId)
        .order("name")
        .order("id")
        .range(from, to),
    ),
    // RLS (attendee_tags_select_visible) returns the tags of visible attendees only.
    fetchAll((from, to) =>
      supabase
        .from("attendee_tags")
        .select("attendee_id, tag_id, kind")
        .eq("event_id", eventId)
        .order("attendee_id")
        .order("tag_id")
        .order("kind")
        .range(from, to),
    ),
    loadTaxonomy(eventId),
  ]);

  const tagsByAttendee = new Map<string, Set<string>>();
  const kindsByAttendee = new Map<string, Record<TagKind, string[]>>();
  for (const row of tagRows) {
    const set = tagsByAttendee.get(row.attendee_id) ?? new Set<string>();
    set.add(row.tag_id);
    tagsByAttendee.set(row.attendee_id, set);
    const kinds = kindsByAttendee.get(row.attendee_id) ?? { interest: [], offer: [], seek: [] };
    if (!kinds[row.kind].includes(row.tag_id)) kinds[row.kind].push(row.tag_id);
    kindsByAttendee.set(row.attendee_id, kinds);
  }

  return {
    entries: people.map((p) => ({
      id: p.id,
      name: p.name,
      company: p.company,
      jobTitle: p.job_title,
      bio: p.bio,
      photoPath: p.photo_path,
      groupId: p.group_id,
      tagIds: [...(tagsByAttendee.get(p.id) ?? [])],
      tagsByKind: kindsByAttendee.get(p.id) ?? { interest: [], offer: [], seek: [] },
    })),
    ...taxonomy,
  };
}

export type PersonProfile = {
  id: string;
  name: string;
  company: string | null;
  jobTitle: string | null;
  bio: string | null;
  photoPath: string | null;
  links: ProfileLink[];
  groupId: string | null;
  tags: Record<TagKind, string[]>;
};

/**
 * One attendee of `eventId` as the caller may see them, or null when they do not exist, are in
 * another event, or are hidden from the caller (RLS cannot tell these apart, and neither do we).
 */
export async function loadPerson(eventId: string, attendeeId: string): Promise<PersonProfile | null> {
  const supabase = await createClient();
  const [person, tagRows] = await Promise.all([
    supabase
      .from("attendee_directory")
      .select("id, name, company, job_title, bio, photo_path, links, group_id")
      .eq("event_id", eventId)
      .eq("id", attendeeId)
      .maybeSingle(),
    supabase.from("attendee_tags").select("tag_id, kind").eq("event_id", eventId).eq("attendee_id", attendeeId),
  ]);
  if (person.error || tagRows.error) throw new Error("Could not load this profile.");
  if (!person.data) return null;

  const tags: Record<TagKind, string[]> = { interest: [], offer: [], seek: [] };
  for (const row of tagRows.data ?? []) tags[row.kind].push(row.tag_id);

  return {
    id: person.data.id,
    name: person.data.name,
    company: person.data.company,
    jobTitle: person.data.job_title,
    bio: person.data.bio,
    photoPath: person.data.photo_path,
    links: readStoredLinks(person.data.links),
    groupId: person.data.group_id,
    tags,
  };
}

/** True when the group rules, blocks and event status let the caller request a meeting with this attendee. */
export async function canRequestMeeting(fromAttendeeId: string, toAttendeeId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("can_request_meeting", {
    from_attendee: fromAttendeeId,
    to_attendee: toAttendeeId,
  });
  return !error && data === true;
}
