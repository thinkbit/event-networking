import { freeSlots, type RequestView, type SlotOption } from "@/lib/domain/meeting-requests";
import { createClient } from "@/lib/supabase/server";

/**
 * Reads for the attendee's meeting requests (NET-06-1). Everything goes through RLS as the
 * signed-in user: requests only where they are sender or receiver, the other person from
 * `attendee_directory` (never an email), slots and locations of the event they joined. Server-only.
 */

const MAX_REQUESTS = 200;

/** Requests the caller sent or received in one event, with the other person, the time and (once accepted) the table. */
export async function loadMyRequests(eventId: string, myAttendeeId: string): Promise<RequestView[]> {
  const supabase = await createClient();
  // Organizers who are also attendees can read every request of their event: always filter on "me".
  const { data: rows, error } = await supabase
    .from("meeting_requests")
    .select("id, from_attendee_id, to_attendee_id, slot_id, message, status, created_at")
    .eq("event_id", eventId)
    .or(`from_attendee_id.eq.${myAttendeeId},to_attendee_id.eq.${myAttendeeId}`)
    .order("created_at", { ascending: false })
    .limit(MAX_REQUESTS);
  if (error) throw new Error("Could not load your meeting requests.");
  if (!rows || rows.length === 0) return [];

  const otherId = (r: (typeof rows)[number]) => (r.from_attendee_id === myAttendeeId ? r.to_attendee_id : r.from_attendee_id);
  const slotIds = [...new Set(rows.map((r) => r.slot_id))];
  const otherIds = [...new Set(rows.map(otherId))];
  const acceptedIds = rows.filter((r) => r.status === "accepted").map((r) => r.id);

  const [slots, people, meetings] = await Promise.all([
    supabase.from("slots").select("id, starts_at, ends_at").eq("event_id", eventId).in("id", slotIds),
    supabase.from("attendee_directory").select("id, name").eq("event_id", eventId).in("id", otherIds),
    acceptedIds.length > 0
      ? supabase.from("meetings").select("request_id, location_id").eq("event_id", eventId).neq("status", "cancelled").in("request_id", acceptedIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (slots.error || people.error || meetings.error) throw new Error("Could not load your meeting requests.");

  const locationIds = [...new Set((meetings.data ?? []).map((m) => m.location_id))];
  const locations =
    locationIds.length > 0
      ? await supabase.from("locations").select("id, name").eq("event_id", eventId).in("id", locationIds)
      : { data: [], error: null };
  if (locations.error) throw new Error("Could not load your meeting requests.");

  const slotById = new Map((slots.data ?? []).map((s) => [s.id, s]));
  const nameById = new Map((people.data ?? []).map((p) => [p.id, p.name]));
  const locationName = new Map((locations.data ?? []).map((l) => [l.id, l.name]));
  const tableByRequest = new Map(
    (meetings.data ?? []).flatMap((m) => (m.request_id ? [[m.request_id, locationName.get(m.location_id) ?? null] as const] : [])),
  );

  return rows.flatMap((r): RequestView[] => {
    const slot = slotById.get(r.slot_id);
    if (!slot) return [];
    const other = otherId(r);
    return [
      {
        id: r.id,
        fromAttendeeId: r.from_attendee_id,
        toAttendeeId: r.to_attendee_id,
        slotId: r.slot_id,
        message: r.message,
        status: r.status,
        createdAt: r.created_at,
        otherId: other,
        // The directory hides people who blocked the caller or whom the caller blocked.
        otherName: nameById.get(other) ?? "Attendee",
        direction: r.from_attendee_id === myAttendeeId ? "sent" : "received",
        startsAt: slot.starts_at,
        endsAt: slot.ends_at,
        locationName: tableByRequest.get(r.id) ?? null,
      },
    ];
  });
}

/** A person the caller may ask, as shown above the slot list. */
export type Recipient = { id: string; name: string; company: string | null; jobTitle: string | null };

export async function loadRecipient(eventId: string, attendeeId: string): Promise<Recipient | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("attendee_directory")
    .select("id, name, company, job_title")
    .eq("event_id", eventId)
    .eq("id", attendeeId)
    .maybeSingle();
  if (error) throw new Error("Could not load this person.");
  return data ? { id: data.id, name: data.name, company: data.company, jobTitle: data.job_title } : null;
}

/** Slot ids in which an attendee is busy (a meeting or a blocked slot), without saying why. */
export async function loadBusySlotIds(attendeeId: string): Promise<string[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("attendee_busy_slots", { attendee: attendeeId });
  if (error) throw new Error("Could not load the free slots.");
  return data ?? [];
}

/**
 * The slots the caller can offer `otherId`: free for both, not already requested from this person,
 * and not over yet. The database re-checks when the other person accepts (NW001).
 */
export async function loadFreeSlots(eventId: string, myAttendeeId: string, otherId: string): Promise<SlotOption[]> {
  const supabase = await createClient();
  const [slots, mine, theirs, pending] = await Promise.all([
    supabase.from("slots").select("id, starts_at, ends_at").eq("event_id", eventId).order("starts_at"),
    loadBusySlotIds(myAttendeeId),
    loadBusySlotIds(otherId),
    supabase
      .from("meeting_requests")
      .select("slot_id")
      .eq("event_id", eventId)
      .eq("from_attendee_id", myAttendeeId)
      .eq("to_attendee_id", otherId)
      .eq("status", "pending"),
  ]);
  if (slots.error || pending.error) throw new Error("Could not load the free slots.");

  return freeSlots(
    (slots.data ?? []).map((s) => ({ id: s.id, startsAt: s.starts_at, endsAt: s.ends_at })),
    { busyIds: [...mine, ...theirs], requestedIds: (pending.data ?? []).map((r) => r.slot_id), now: new Date() },
  );
}
