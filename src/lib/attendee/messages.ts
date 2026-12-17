import { createClient } from "@/lib/supabase/server";
import {
  THREAD_MESSAGE_LIMIT,
  sortThreads,
  toChatMessage,
  toThread,
  type ChatMessage,
  type Thread,
} from "@/lib/domain/messages";

/**
 * Reads and writes for messaging (NET-07-1). Everything runs as the signed-in user, so RLS is the
 * real check: only the two people of a thread read it, only the recipient can mark it read, and
 * sending goes through networking.send_message() (NW003 unless a non-cancelled meeting exists and
 * nobody blocked anybody). Callers pass ids that were already validated as uuids (zod). Server-only.
 */

/** The caller's JOINED attendee id in the event, or null. Never taken from the client. */
export async function myAttendeeId(eventId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_attendee_id", { event: eventId });
  return error ? null : data;
}

/** The caller's threads in an event, newest message first (see networking.my_message_threads). */
export async function loadThreads(eventId: string): Promise<Thread[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_message_threads", { p_event: eventId });
  if (error) throw new Error("Could not load your messages.");
  return sortThreads((data ?? []).map(toThread));
}

export type ChatPartner = {
  id: string;
  name: string;
  company: string | null;
  jobTitle: string | null;
  photoPath: string | null;
};

/**
 * The other person's name card, read from attendee_directory (never from attendees: that has
 * emails and badge codes). Null when they are not visible to the caller, e.g. after a block.
 */
export async function loadChatPartner(eventId: string, otherId: string): Promise<ChatPartner | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("attendee_directory")
    .select("id, name, company, job_title, photo_path")
    .eq("event_id", eventId)
    .eq("id", otherId)
    .maybeSingle();
  if (error || !data) return null;
  return { id: data.id, name: data.name, company: data.company, jobTitle: data.job_title, photoPath: data.photo_path };
}

/** True when the caller may send to `otherId` right now (a non-cancelled meeting and no block). */
export async function canMessage(meId: string, otherId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("can_message", { sender: meId, recipient: otherId });
  return !error && data === true;
}

/** The newest messages between the caller and `otherId`, oldest first. */
export async function loadThreadMessages(eventId: string, meId: string, otherId: string): Promise<ChatMessage[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("messages")
    .select("id, sender_attendee_id, recipient_attendee_id, body, created_at, read_at")
    .eq("event_id", eventId)
    .or(
      `and(sender_attendee_id.eq.${meId},recipient_attendee_id.eq.${otherId}),and(sender_attendee_id.eq.${otherId},recipient_attendee_id.eq.${meId})`,
    )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(THREAD_MESSAGE_LIMIT);
  if (error) throw new Error("Could not load this conversation.");
  return (data ?? []).map(toChatMessage).reverse();
}

/** Marks everything `otherId` sent to the caller as read. Returns how many messages changed. */
export async function markThreadRead(eventId: string, meId: string, otherId: string): Promise<number> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("messages")
    .update({ read_at: new Date().toISOString() })
    .eq("event_id", eventId)
    .eq("recipient_attendee_id", meId)
    .eq("sender_attendee_id", otherId)
    .is("read_at", null)
    .select("id");
  if (error) return 0;
  return data?.length ?? 0;
}
