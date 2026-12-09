import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ACTIVE_EVENT_COOKIE, pickActiveEventId } from "@/lib/active-event";
import { getMyOrgs, loadOrganizerEvents, type OrganizerEvent } from "@/lib/organizer/events";
import type { OrgRole } from "@/lib/supabase/types";

export type ResolvedOrganizerEvent =
  | { kind: "none" }
  | { kind: "ok"; events: OrganizerEvent[]; event: OrganizerEvent; role: OrgRole };

/**
 * The event an /organize page shows: ?event= when it is an event of one of the caller's own
 * organizations (anything else is a 403, never a silent fallback), else the nw_event cookie's,
 * else the soonest open event. Also returns the caller's role in that event's organization.
 * Throws when the data cannot be loaded (the route's error.tsx shows it).
 */
export async function resolveOrganizerEvent(requestedId: string | null): Promise<ResolvedOrganizerEvent> {
  const orgs = await getMyOrgs();
  const events = await loadOrganizerEvents(orgs.map((org) => org.orgId));
  if (events.length === 0) return { kind: "none" };

  if (requestedId && !events.some((event) => event.id === requestedId)) redirect("/forbidden");

  const cookieEvent = (await cookies()).get(ACTIVE_EVENT_COOKIE)?.value;
  const eventId =
    requestedId ??
    pickActiveEventId(
      cookieEvent,
      events.map((event) => ({ id: event.id, startsOn: event.startsOn, status: event.status })),
    );
  const event = events.find((candidate) => candidate.id === eventId) ?? events[0];
  const role = orgs.find((org) => org.orgId === event.orgId)?.role;
  if (!role) redirect("/forbidden");
  return { kind: "ok", events, event, role };
}
