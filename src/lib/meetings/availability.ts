import type { SlotOption } from "@/lib/domain/meeting-requests";
import { createClient } from "@/lib/supabase/server";

/**
 * Reads for the attendee's own availability page (NET-05-2), as the signed-in user through RLS:
 * the event's slots, the slots they blocked (own rows only) and their busy slots from
 * `attendee_busy_slots()` (meetings and blocks, without the reason). Server-only.
 */
export type MyAvailability = {
  slots: SlotOption[];
  blockedIds: string[];
  busyIds: string[];
};

export async function loadMyAvailability(eventId: string, myAttendeeId: string): Promise<MyAvailability> {
  const supabase = await createClient();
  const [slots, blocks, busy] = await Promise.all([
    supabase.from("slots").select("id, starts_at, ends_at").eq("event_id", eventId).order("starts_at"),
    // Organizers can read every attendee's blocks: always filter on "me".
    supabase.from("availability_blocks").select("slot_id").eq("event_id", eventId).eq("attendee_id", myAttendeeId),
    supabase.rpc("attendee_busy_slots", { attendee: myAttendeeId }),
  ]);
  if (slots.error || blocks.error || busy.error) throw new Error("Could not load your availability.");

  return {
    slots: (slots.data ?? []).map((s) => ({ id: s.id, startsAt: s.starts_at, endsAt: s.ends_at })),
    blockedIds: (blocks.data ?? []).map((b) => b.slot_id),
    busyIds: busy.data ?? [],
  };
}
