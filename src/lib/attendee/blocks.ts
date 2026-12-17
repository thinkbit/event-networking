import { createClient } from "@/lib/supabase/server";

/** One person the caller blocked. Name, company and title only: never an email or badge code. */
export type BlockedPerson = {
  attendeeId: string;
  name: string;
  company: string | null;
  jobTitle: string | null;
  blockedAt: string;
};

/**
 * The caller's own Blocked list for an event. A blocker cannot see the person in attendee_directory
 * (that is what a block does), so this goes through networking.my_blocked_attendees(), which only
 * ever answers for the caller's own attendee row. Server-only.
 */
export async function loadBlockedPeople(eventId: string): Promise<BlockedPerson[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_blocked_attendees", { p_event: eventId });
  if (error) throw new Error("Could not load your Blocked list.");
  return (data ?? []).map((row) => ({
    attendeeId: row.attendee_id,
    name: row.name,
    company: row.company,
    jobTitle: row.job_title,
    blockedAt: row.blocked_at,
  }));
}
