import { createClient } from "@/lib/supabase/server";
import { toContact, type Contact } from "@/lib/domain/contacts";

/**
 * Reads for contacts and the badge (NET-07-2). Everything runs as the signed-in user: contacts are
 * private to their owner (RLS), and the functions below answer only about the caller. The `attendees`
 * table is never read here (it holds emails and badge codes). Server-only.
 */

/** The caller's own badge code in the event, or null when they have not joined it. */
export async function loadMyBadgeCode(eventId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_badge_code", { p_event: eventId });
  if (error) throw new Error("Could not load your badge.");
  return data;
}

/** The caller's saved contacts in the event, by name (see networking.my_contacts). */
export async function loadContacts(eventId: string): Promise<Contact[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_contacts", { p_event: eventId });
  if (error) throw new Error("Could not load your contacts.");
  return (data ?? []).map(toContact);
}
