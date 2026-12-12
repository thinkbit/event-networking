import { errorMessage } from "@/lib/domain/errors";
import {
  MEETINGS_PAGE_SIZE,
  parseMeetingRows,
  type MeetingFilters,
  type MeetingRow,
} from "@/lib/domain/meetings";
import { createClient } from "@/lib/supabase/server";

export type MeetingsResult =
  | { ok: true; rows: MeetingRow[]; total: number }
  | { ok: false; forbidden: boolean; message: string };

/**
 * One page of the organizer meetings table. Filtering, ordering and paging all happen in the
 * database (networking.event_meetings, which re-checks networking.can_manage_event), so the
 * browser never receives more than one page of rows.
 */
export async function loadMeetings(eventId: string, filters: MeetingFilters): Promise<MeetingsResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("event_meetings", {
    p_event: eventId,
    p_day: filters.day,
    p_status: filters.status,
    p_location: filters.location,
    p_group: filters.group,
    p_limit: MEETINGS_PAGE_SIZE,
    p_offset: (filters.page - 1) * MEETINGS_PAGE_SIZE,
  });
  if (error) return { ok: false, forbidden: error.code === "NW003", message: errorMessage(error) };
  let parsed: ReturnType<typeof parseMeetingRows>;
  try {
    parsed = parseMeetingRows(data);
  } catch {
    return { ok: false, forbidden: false, message: "The meetings list returned unexpected data." };
  }
  return { ok: true, total: parsed.total, rows: await markOrganizerBooked(eventId, parsed.rows) };
}

/**
 * Flags the rows an organizer booked (NET-06-5). event_meetings() does not return that column, so one
 * extra read of this page's meetings (RLS: organizers read their event's meetings) fills it in. If the
 * read fails the table still shows, without the label.
 */
async function markOrganizerBooked(eventId: string, rows: MeetingRow[]): Promise<MeetingRow[]> {
  if (rows.length === 0) return rows;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("meetings")
    .select("id")
    .eq("event_id", eventId)
    .eq("booked_by_organizer", true)
    .in("id", rows.map((row) => row.id));
  if (error) return rows;
  const booked = new Set((data ?? []).map((meeting) => meeting.id));
  return rows.map((row) => (booked.has(row.id) ? { ...row, bookedByOrganizer: true } : row));
}

export type FilterOption = { id: string; name: string };

export type MeetingFilterOptions = { locations: FilterOption[]; groups: FilterOption[] };

/** Locations and attendee groups of the event for the filter dropdowns (RLS: organizers read them). */
export async function loadFilterOptions(
  eventId: string,
): Promise<{ ok: true; options: MeetingFilterOptions } | { ok: false }> {
  const supabase = await createClient();
  const [locations, groups] = await Promise.all([
    supabase.from("locations").select("id, name").eq("event_id", eventId).order("sort_order").order("name"),
    supabase.from("attendee_groups").select("id, name").eq("event_id", eventId).order("sort_order").order("name"),
  ]);
  if (locations.error || groups.error) return { ok: false };
  return { ok: true, options: { locations: locations.data ?? [], groups: groups.data ?? [] } };
}
