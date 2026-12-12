import { toRequestLimits, type RequestLimits } from "@/lib/domain/request-limits";
import { createClient } from "@/lib/supabase/server";

/**
 * The request limits of an event (NET-06-5): no row or a null column is "no limit"; null means the
 * limits could not be read. The database enforces the real values: callers only use this for the
 * numbers in messages and for the settings form. Attendees of the event and its organizers can read
 * the row (RLS).
 */
export async function loadRequestLimits(eventId: string): Promise<RequestLimits | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("request_limits")
    .select("max_requests_per_day, max_pending_requests")
    .eq("event_id", eventId)
    .maybeSingle();
  if (error) return null;
  return toRequestLimits(data);
}
