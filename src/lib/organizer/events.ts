import { cache } from "react";
import { z } from "zod";

import { requireOrganizer } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import type { EventStatus, JoinMode, OrgRole } from "@/lib/supabase/types";

/** An organization the signed-in user is staff of, with their role in it. Server-only. */
export type MyOrg = { orgId: string; orgName: string; role: OrgRole };

export type OrganizerEvent = {
  id: string;
  orgId: string;
  name: string;
  startsOn: string;
  endsOn: string;
  timeZone: string;
  venue: string | null;
  description: string | null;
  status: EventStatus;
  createdAt: string;
  joinCode: string;
  joinMode: JoinMode;
};

const EVENT_COLUMNS = "id, org_id, name, starts_on, ends_on, time_zone, venue, description, status, created_at, join_code, join_mode";

type EventRow = {
  id: string;
  org_id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  time_zone: string;
  venue: string | null;
  description: string | null;
  status: EventStatus;
  created_at: string;
  join_code: string;
  join_mode: JoinMode;
};

function toEvent(row: EventRow): OrganizerEvent {
  return {
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    timeZone: row.time_zone,
    venue: row.venue,
    description: row.description,
    status: row.status,
    createdAt: row.created_at,
    joinCode: row.join_code,
    joinMode: row.join_mode,
  };
}

/**
 * The caller's own org roles (never other people's), sorted by org name. Server Actions call this
 * directly (always fresh); pages use the per-request cached getMyOrgs().
 */
export async function loadMyOrgs(): Promise<MyOrg[]> {
  const user = await requireOrganizer();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("org_roles")
    .select("org_id, role, organizations (name)")
    .eq("profile_id", user.id);
  if (error) throw new Error("Could not load your organizations.");
  return (data ?? [])
    .map((row) => ({ orgId: row.org_id, orgName: row.organizations?.name ?? "Organization", role: row.role }))
    .sort((a, b) => a.orgName.localeCompare(b.orgName));
}

export const getMyOrgs = cache(loadMyOrgs);

/**
 * Events of the organizations the caller is staff of, newest start date first. Filtering by the
 * caller's own orgs (on top of RLS) keeps out events they can read only as an attendee or as a
 * platform admin, so /organize never shows another organization's events.
 */
export async function loadOrganizerEvents(orgIds: string[]): Promise<OrganizerEvent[]> {
  if (orgIds.length === 0) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .select(EVENT_COLUMNS)
    .in("org_id", orgIds)
    .order("starts_on", { ascending: false })
    .order("name");
  if (error) throw new Error("Could not load events.");
  return (data ?? []).map(toEvent);
}

const idSchema = z.uuid();

/**
 * One event of the caller's organizations with the caller's role in its org, or null (unknown id,
 * malformed id, or an event of another organization: callers answer with notFound()).
 */
export async function loadOrganizerEvent(id: string): Promise<{ event: OrganizerEvent; role: OrgRole; orgName: string } | null> {
  if (!idSchema.safeParse(id).success) return null;
  const orgs = await loadMyOrgs();
  if (orgs.length === 0) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .select(EVENT_COLUMNS)
    .eq("id", id)
    .in(
      "org_id",
      orgs.map((o) => o.orgId),
    )
    .maybeSingle();
  if (error || !data) return null;
  const org = orgs.find((o) => o.orgId === data.org_id);
  if (!org) return null;
  return { event: toEvent(data), role: org.role, orgName: org.orgName };
}

export type Organizer = { id: string; profileId: string; name: string; email: string | null; role: OrgRole; createdAt: string };

/** The organizers (org_roles) of one org the caller is staff of. RLS: org_roles_select_staff_or_own. */
export async function loadOrganizers(orgId: string): Promise<Organizer[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("org_roles")
    .select("id, profile_id, role, created_at, profiles (display_name, email)")
    .eq("org_id", orgId);
  if (error) throw new Error("Could not load organizers.");
  const order: Record<OrgRole, number> = { owner: 0, admin: 1, staff: 2 };
  return (data ?? [])
    .map((row) => ({
      id: row.id,
      profileId: row.profile_id,
      name: row.profiles?.display_name || row.profiles?.email?.split("@")[0] || "Organizer",
      email: row.profiles?.email ?? null,
      role: row.role,
      createdAt: row.created_at,
    }))
    .sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name));
}
