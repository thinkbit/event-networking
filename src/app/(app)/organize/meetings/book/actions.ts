"use server";

import { revalidatePath } from "next/cache";

import { requireOrganizer } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import { formatDayLabel } from "@/lib/domain/meeting-requests";
import { formatTimeRange } from "@/lib/domain/meeting-time";
import { bookingErrorMessage, bookingSuccessMessage, organizerBookingInput } from "@/lib/domain/organizer-booking";
import { localDay } from "@/lib/domain/slots";
import { createClient } from "@/lib/supabase/server";

/**
 * Books a meeting for two attendees (NET-06-5). The action checks the session and validates its
 * input with zod (safeParse: a ZodError would repeat the rejected value); then
 * organizer_book_meeting() checks that the caller manages the slot's event, that both people joined,
 * that neither blocked the other, the double-booking rules and the tables, and writes the audit row.
 * Messages are fixed; database text is never shown.
 */

export type BookingResult = { ok: true; message: string } | { ok: false; message: string };

const DONE = "Meeting booked. Both attendees will see it in their agenda.";

export async function bookMeeting(input: {
  eventId: string;
  attendeeA: string;
  attendeeB: string;
  slotId: string;
}): Promise<BookingResult> {
  await requireOrganizer();
  const parsed = organizerBookingInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "That request was not valid. Refresh the page and try again." };
  const { eventId, attendeeA, attendeeB, slotId } = parsed.data;

  const supabase = await createClient();
  const { data: meetingId, error } = await supabase.rpc("organizer_book_meeting", {
    p_attendee_a: attendeeA,
    p_attendee_b: attendeeB,
    p_slot: slotId,
  });
  if (error || !meetingId) return { ok: false, message: error ? bookingErrorMessage(error) : errorMessage(null) };

  revalidatePath("/organize/meetings");
  revalidatePath("/organize");
  revalidatePath("/agenda");
  return { ok: true, message: await describeBooking({ eventId, meetingId, attendeeA, attendeeB }) };
}

/** "Booked A and B on Thu 10 Dec, 9:15–9:30 AM at Table 2." The booking is done: any failure here falls back to a plain message. */
async function describeBooking(input: { eventId: string; meetingId: string; attendeeA: string; attendeeB: string }): Promise<string> {
  try {
    const supabase = await createClient();
    const meeting = await supabase.from("meetings").select("slot_id, location_id").eq("id", input.meetingId).maybeSingle();
    if (meeting.error || !meeting.data) return DONE;
    const [slot, location, people, event] = await Promise.all([
      supabase.from("slots").select("starts_at, ends_at").eq("id", meeting.data.slot_id).maybeSingle(),
      supabase.from("locations").select("name").eq("id", meeting.data.location_id).maybeSingle(),
      supabase.from("attendee_directory").select("id, name").eq("event_id", input.eventId).in("id", [input.attendeeA, input.attendeeB]),
      supabase.from("events").select("time_zone").eq("id", input.eventId).maybeSingle(),
    ]);
    if (!slot.data || !event.data || !people.data) return DONE;
    const name = (id: string) => people.data.find((person) => person.id === id)?.name;
    const a = name(input.attendeeA);
    const b = name(input.attendeeB);
    if (!a || !b) return DONE;
    const zone = event.data.time_zone;
    const when = `${formatDayLabel(localDay(new Date(slot.data.starts_at), zone))}, ${formatTimeRange(slot.data.starts_at, slot.data.ends_at, zone)}`;
    return bookingSuccessMessage({ a, b, when, location: location.data?.name ?? null });
  } catch {
    return DONE;
  }
}
