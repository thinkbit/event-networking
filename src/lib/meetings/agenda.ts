import type { AgendaMeeting } from "@/lib/domain/agenda";
import { createClient } from "@/lib/supabase/server";

/**
 * Reads for the attendee's agenda (NET-06-2), all through RLS as the signed-in user: only meetings
 * they are part of, the other person from `attendee_directory` (never an email). Server-only.
 */

const MAX_MEETINGS = 200;

const MEETING_COLUMNS = "id, slot_id, location_id, attendee_a, attendee_b, status, booked_by_organizer";

type MeetingRow = {
  id: string;
  slot_id: string;
  location_id: string;
  attendee_a: string;
  attendee_b: string;
  status: AgendaMeeting["status"];
  booked_by_organizer: boolean;
};

async function toAgenda(eventId: string, myAttendeeId: string, rows: MeetingRow[]): Promise<AgendaMeeting[]> {
  if (rows.length === 0) return [];
  const supabase = await createClient();
  const otherOf = (m: MeetingRow) => (m.attendee_a === myAttendeeId ? m.attendee_b : m.attendee_a);
  const [slots, locations, people] = await Promise.all([
    supabase.from("slots").select("id, starts_at, ends_at").eq("event_id", eventId).in("id", [...new Set(rows.map((m) => m.slot_id))]),
    supabase.from("locations").select("id, name").eq("event_id", eventId).in("id", [...new Set(rows.map((m) => m.location_id))]),
    supabase.from("attendee_directory").select("id, name").eq("event_id", eventId).in("id", [...new Set(rows.map(otherOf))]),
  ]);
  if (slots.error || locations.error || people.error) throw new Error("Could not load your agenda.");

  const slotById = new Map((slots.data ?? []).map((s) => [s.id, s]));
  const locationName = new Map((locations.data ?? []).map((l) => [l.id, l.name]));
  const nameById = new Map((people.data ?? []).map((p) => [p.id, p.name]));

  return rows.flatMap((m): AgendaMeeting[] => {
    const slot = slotById.get(m.slot_id);
    if (!slot) return [];
    return [
      {
        id: m.id,
        slotId: m.slot_id,
        startsAt: slot.starts_at,
        endsAt: slot.ends_at,
        locationName: locationName.get(m.location_id) ?? "Table to be confirmed",
        status: m.status,
        otherId: otherOf(m),
        // The directory hides people who blocked the caller or whom the caller blocked.
        otherName: nameById.get(otherOf(m)) ?? "Attendee",
        bookedByOrganizer: m.booked_by_organizer,
      },
    ];
  });
}

/** The caller's meetings in one event: scheduled and cancelled ones, and (NET-07-5) the held and no-show ones, which are the past meetings they can rate. */
export async function loadAgenda(eventId: string, myAttendeeId: string): Promise<AgendaMeeting[]> {
  const supabase = await createClient();
  // Organizers who are also attendees can read every meeting of their event: always filter on "me".
  const { data, error } = await supabase
    .from("meetings")
    .select(MEETING_COLUMNS)
    .eq("event_id", eventId)
    .in("status", ["scheduled", "cancelled", "held", "no_show"])
    .or(`attendee_a.eq.${myAttendeeId},attendee_b.eq.${myAttendeeId}`)
    .limit(MAX_MEETINGS);
  if (error) throw new Error("Could not load your agenda.");
  return toAgenda(eventId, myAttendeeId, data ?? []);
}

/** One of the caller's own scheduled meetings (for "propose a new time"), or null. */
export async function loadMyScheduledMeeting(eventId: string, myAttendeeId: string, meetingId: string): Promise<AgendaMeeting | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("meetings")
    .select(MEETING_COLUMNS)
    .eq("event_id", eventId)
    .eq("id", meetingId)
    .eq("status", "scheduled")
    .or(`attendee_a.eq.${myAttendeeId},attendee_b.eq.${myAttendeeId}`)
    .maybeSingle();
  if (error) throw new Error("Could not load this meeting.");
  if (!data) return null;
  return (await toAgenda(eventId, myAttendeeId, [data]))[0] ?? null;
}
