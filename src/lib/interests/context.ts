import { cookies } from "next/headers";

import { ACTIVE_EVENT_COOKIE, pickActiveEventId, type EventChoice } from "@/lib/active-event";
import { createClient } from "@/lib/supabase/server";
import type { EventStatus } from "@/lib/supabase/types";

export type EventOption = EventChoice & { name: string };

type EventRow = { id: string; name: string; starts_on: string; status: EventStatus };

function toOption(e: EventRow): EventOption {
  return { id: e.id, name: e.name, startsOn: e.starts_on, status: e.status };
}

/**
 * The signed-in user's current event as an attendee: the `nw_event` cookie if they joined that
 * event, else pickActiveEventId() over their joined events. Null when they have joined nothing.
 * Only rows RLS returns are used (the cookie is never trusted on its own).
 */
export async function getAttendeeContext(
  userId: string,
): Promise<{ eventId: string; eventName: string; attendeeId: string; events: EventOption[] } | null> {
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("attendees")
    .select("id, event_id")
    .eq("user_id", userId)
    .eq("status", "joined");
  if (!rows || rows.length === 0) return null;

  const { data: events } = await supabase
    .from("events")
    .select("id, name, starts_on, status")
    .in(
      "id",
      rows.map((r) => r.event_id),
    );
  const options = (events ?? []).map(toOption);

  const cookieStore = await cookies();
  const eventId = pickActiveEventId(cookieStore.get(ACTIVE_EVENT_COOKIE)?.value, options);
  const attendee = rows.find((r) => r.event_id === eventId);
  const event = options.find((e) => e.id === eventId);
  if (!attendee || !event) return null;
  return { eventId: event.id, eventName: event.name, attendeeId: attendee.id, events: options };
}

/**
 * Events the user organizes (any org role in the event's organization), and the one to show:
 * `requested` (e.g. ?event=) if it is one of them, else the cookie's, else pickActiveEventId().
 */
export async function getManagedEventContext(
  userId: string,
  requested: string | null | undefined,
): Promise<{ events: EventOption[]; eventId: string | null }> {
  const supabase = await createClient();
  const { data: roles } = await supabase.from("org_roles").select("org_id").eq("profile_id", userId);
  const orgIds = [...new Set((roles ?? []).map((r) => r.org_id))];
  if (orgIds.length === 0) return { events: [], eventId: null };

  const { data: events } = await supabase
    .from("events")
    .select("id, name, starts_on, status")
    .in("org_id", orgIds)
    .order("starts_on", { ascending: false });
  const options = (events ?? []).map(toOption);

  if (requested && options.some((e) => e.id === requested)) return { events: options, eventId: requested };
  const cookieStore = await cookies();
  return { events: options, eventId: pickActiveEventId(cookieStore.get(ACTIVE_EVENT_COOKIE)?.value, options) };
}
