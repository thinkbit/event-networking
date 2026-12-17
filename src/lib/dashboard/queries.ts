import { errorMessage } from "@/lib/domain/errors";
import { parseEventDashboard, type EventDashboard } from "@/lib/domain/dashboard";
import type { createClient } from "@/lib/supabase/server";
import type { EventStatus } from "@/lib/supabase/types";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type ManagedEvent = {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  status: EventStatus;
  timeZone: string;
};

/**
 * Events of the organizations where the user holds an org role. The events table is also readable
 * for events the user only ATTENDS (and by platform admins), so this filters by the user's own
 * org_roles. The dashboard RPC repeats the check (networking.can_manage_event).
 */
export async function listManagedEvents(supabase: Supabase, userId: string): Promise<ManagedEvent[]> {
  const { data: roles, error: rolesError } = await supabase
    .from("org_roles")
    .select("org_id")
    .eq("profile_id", userId);
  if (rolesError) throw new Error(errorMessage(rolesError));

  const orgIds = [...new Set((roles ?? []).map((role) => role.org_id))];
  if (orgIds.length === 0) return [];

  const { data, error } = await supabase
    .from("events")
    .select("id, name, starts_on, ends_on, status, time_zone")
    .in("org_id", orgIds)
    .order("starts_on", { ascending: false })
    .limit(100);
  if (error) throw new Error(errorMessage(error));

  return (data ?? []).map((event) => ({
    id: event.id,
    name: event.name,
    startsOn: event.starts_on,
    endsOn: event.ends_on,
    status: event.status,
    timeZone: event.time_zone,
  }));
}

export type DashboardResult =
  | { ok: true; dashboard: EventDashboard }
  | { ok: false; forbidden: boolean; message: string };

/** Calls networking.event_dashboard(): the counting happens in the database, not in the browser. */
export async function fetchEventDashboard(supabase: Supabase, eventId: string): Promise<DashboardResult> {
  const { data, error } = await supabase.rpc("event_dashboard", { p_event: eventId });
  if (error) {
    return { ok: false, forbidden: error.code === "NW003", message: errorMessage(error) };
  }
  try {
    return { ok: true, dashboard: parseEventDashboard(data) };
  } catch {
    return { ok: false, forbidden: false, message: "The dashboard returned unexpected data." };
  }
}
