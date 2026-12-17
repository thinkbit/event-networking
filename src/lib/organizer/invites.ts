import type { InviteListItem } from "@/lib/domain/invite-import";
import { createClient } from "@/lib/supabase/server";

/** Upper bound for one event's invite list; events are far smaller in practice. */
export const INVITE_LIST_LIMIT = 5000;

/** Attendee groups of an event, in display order. RLS: organizers and attendees of the event. */
export async function loadEventGroups(eventId: string): Promise<{ id: string; name: string }[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("attendee_groups")
    .select("id, name")
    .eq("event_id", eventId)
    .order("sort_order")
    .order("name");
  if (error) throw new Error("Could not load attendee groups.");
  return data ?? [];
}

/**
 * Every attendee row of an event (invited, joined, removed) with its group name, oldest first.
 * RLS: attendees_select_own_managers_or_platform (callers must have checked can_manage_event).
 */
export async function loadInvites(eventId: string): Promise<InviteListItem[]> {
  const supabase = await createClient();
  const [{ data, error }, groups] = await Promise.all([
    supabase
      .from("attendees")
      .select("id, name, email, company, group_id, status, joined_at")
      .eq("event_id", eventId)
      .order("created_at")
      .order("name")
      .limit(INVITE_LIST_LIMIT),
    loadEventGroups(eventId),
  ]);
  if (error) throw new Error("Could not load the invite list.");
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    company: row.company,
    groupName: row.group_id ? (groupName.get(row.group_id) ?? null) : null,
    status: row.status,
    joinedAt: row.joined_at,
  }));
}

/** Lowercased emails already in the event (any status), for the duplicate check. */
export async function loadExistingEmails(eventId: string): Promise<Set<string>> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("attendees").select("email").eq("event_id", eventId).limit(50000);
  if (error) throw new Error("Could not load the invite list.");
  return new Set((data ?? []).map((r) => r.email.toLowerCase()));
}
