import type { AssignmentRow, GroupSummary } from "@/lib/domain/groups";
import { liveRules } from "@/lib/domain/groups";
import type { GroupRule } from "@/lib/domain/matching";
import { sortByOrder } from "@/lib/domain/tags";
import { createClient } from "@/lib/supabase/server";

/** Upper bound for one event's attendee list (same as the invite list). */
const ATTENDEE_LIMIT = 5000;

export type GroupSetup = {
  groups: GroupSummary[];
  rules: GroupRule[];
  /** Invited and joined attendees (removed ones are left out). */
  attendees: AssignmentRow[];
};

/**
 * An event's groups (display order), its group rules and its attendees with their group, for the
 * organizer's Groups & rules page. RLS: organizers of the event (callers must have checked that).
 * Throws when any of the three cannot be read, so the page can show its error state.
 */
export async function loadGroupSetup(eventId: string): Promise<GroupSetup> {
  const supabase = await createClient();
  const [groups, rules, attendees] = await Promise.all([
    supabase.from("attendee_groups").select("id, name, sort_order").eq("event_id", eventId),
    supabase.from("group_rules").select("from_group_id, to_group_id").eq("event_id", eventId),
    supabase
      .from("attendees")
      .select("id, name, email, company, group_id, status")
      .eq("event_id", eventId)
      .in("status", ["invited", "joined"])
      .limit(ATTENDEE_LIMIT),
  ]);
  if (groups.error || rules.error || attendees.error) throw new Error("Could not load the groups.");

  const groupList = sortByOrder(groups.data ?? []).map((g) => ({ id: g.id, name: g.name }));
  return {
    groups: groupList,
    rules: liveRules(
      groupList,
      (rules.data ?? []).map((r) => ({ fromGroupId: r.from_group_id, toGroupId: r.to_group_id })),
    ),
    attendees: (attendees.data ?? []).flatMap((a) =>
      a.status === "removed"
        ? []
        : [{ id: a.id, name: a.name, email: a.email, company: a.company, groupId: a.group_id, status: a.status }],
    ),
  };
}

/**
 * True when the caller is owner or admin of the event's organization, so may change its groups and
 * group rules (bug #90). Staff read them only. Display hint: RLS (can_configure_event) decides.
 */
export async function canEditGroupSetup(eventId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("can_configure_event", { event: eventId });
  return !error && data === true;
}
