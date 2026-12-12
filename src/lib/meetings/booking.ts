import { type SlotDay, freeSlots, groupSlotsByDay } from "@/lib/domain/meeting-requests";
import { createClient } from "@/lib/supabase/server";

/** How many attendees the two pickers list (the same cap as the matchmaking pins). */
export const BOOKING_PEOPLE_LIMIT = 500;
const MAX_SLOTS = 500;

export type BookingPerson = { id: string; name: string; company: string | null; groupName: string | null };

export type BookingData = { people: BookingPerson[]; peopleTruncated: boolean; days: SlotDay[] };

const LOAD_ERROR = "Could not load the people and time slots.";

/**
 * What the "Book a meeting" form offers: joined attendees (from `attendee_directory`, never the
 * attendees table with its emails and badge codes) and the slots that are not over yet, grouped by
 * day in the event time zone. Only a convenience: organizer_book_meeting() checks everything again.
 * Throws a fixed message when a read fails (the route's error boundary shows it).
 */
export async function loadBookingData(eventId: string, timeZone: string): Promise<BookingData> {
  const supabase = await createClient();
  const [people, groups, slots] = await Promise.all([
    supabase
      .from("attendee_directory")
      .select("id, name, company, group_id")
      .eq("event_id", eventId)
      .order("name")
      .limit(BOOKING_PEOPLE_LIMIT + 1),
    supabase.from("attendee_groups").select("id, name").eq("event_id", eventId),
    supabase.from("slots").select("id, starts_at, ends_at").eq("event_id", eventId).order("starts_at").limit(MAX_SLOTS),
  ]);
  if (people.error || groups.error || slots.error) throw new Error(LOAD_ERROR);

  const groupName = new Map((groups.data ?? []).map((group) => [group.id, group.name]));
  const rows = people.data ?? [];
  const options = freeSlots(
    (slots.data ?? []).map((slot) => ({ id: slot.id, startsAt: slot.starts_at, endsAt: slot.ends_at })),
    { busyIds: [], now: new Date() },
  );

  return {
    people: rows.slice(0, BOOKING_PEOPLE_LIMIT).map((person) => ({
      id: person.id,
      name: person.name,
      company: person.company,
      groupName: person.group_id ? (groupName.get(person.group_id) ?? null) : null,
    })),
    peopleTruncated: rows.length > BOOKING_PEOPLE_LIMIT,
    days: groupSlotsByDay(options, timeZone),
  };
}
