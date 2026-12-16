import { cookies } from "next/headers";

import { ACTIVE_EVENT_COOKIE, pickActiveEventId } from "@/lib/active-event";
import { isWindowLocked, type BreakDraft } from "@/lib/domain/schedule";
import { formatLocalTime } from "@/lib/domain/slots";
import { createClient } from "@/lib/supabase/server";
import type { EventStatus } from "@/lib/supabase/types";

/**
 * Server-side data for the organizer "Slots & locations" screen (NET-05). Every query goes
 * through RLS: an organizer only gets rows of events their organization runs.
 */

export type ManagedEvent = {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  timeZone: string;
  status: EventStatus;
};

export type ScheduleSlot = { id: string; startsAt: string; endsAt: string; booked: boolean };

export type ScheduleWindow = {
  id: string;
  day: string;
  startAt: string;
  endAt: string;
  slotMinutes: number;
  hasBreaks: boolean;
  /** NET-05-5: breaks in local "HH:mm" times (event time zone), sorted by start. */
  breaks: BreakDraft[];
  slots: ScheduleSlot[];
  /** True when any slot has a meeting or a meeting request: times cannot change. */
  locked: boolean;
};

export type ScheduleLocation = {
  id: string;
  name: string;
  active: boolean;
  sortOrder: number;
  reservedGroupId: string | null;
  reservedGroupName: string | null;
  scheduledMeetings: number;
};

export type ScheduleGroup = { id: string; name: string };

/**
 * meeting_windows.breaks ([{ start_at, end_at }] instants) as local "HH:mm" times. Malformed
 * entries are skipped (the database trigger never stores them).
 */
export function parseBreaks(value: unknown, timeZone: string): BreakDraft[] {
  if (!Array.isArray(value)) return [];
  const out: { start: string; end: string; at: number }[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const { start_at: startAt, end_at: endAt } = item as Record<string, unknown>;
    if (typeof startAt !== "string" || typeof endAt !== "string") continue;
    const start = new Date(startAt);
    const end = new Date(endAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
    out.push({ start: formatLocalTime(start, timeZone), end: formatLocalTime(end, timeZone), at: start.getTime() });
  }
  return out.sort((a, b) => a.at - b.at).map(({ start, end }) => ({ start, end }));
}

/**
 * Events the user organizes, and the one to show: `requested` (?event=) if it is one of them,
 * else the `nw_event` cookie's, else pickActiveEventId(). The cookie is never trusted on its own.
 */
export async function getManagedEvents(
  userId: string,
  requested: string | null | undefined,
): Promise<{ events: ManagedEvent[]; eventId: string | null }> {
  const supabase = await createClient();
  const { data: roles } = await supabase.from("org_roles").select("org_id").eq("profile_id", userId);
  const orgIds = [...new Set((roles ?? []).map((r) => r.org_id))];
  if (orgIds.length === 0) return { events: [], eventId: null };

  const { data } = await supabase
    .from("events")
    .select("id, name, starts_on, ends_on, time_zone, status")
    .in("org_id", orgIds)
    .order("starts_on", { ascending: false });
  const events: ManagedEvent[] = (data ?? []).map((e) => ({
    id: e.id,
    name: e.name,
    startsOn: e.starts_on,
    endsOn: e.ends_on,
    timeZone: e.time_zone,
    status: e.status,
  }));

  if (requested && events.some((e) => e.id === requested)) return { events, eventId: requested };
  const cookieStore = await cookies();
  const eventId = pickActiveEventId(cookieStore.get(ACTIVE_EVENT_COOKIE)?.value, events);
  return { events, eventId };
}

/** Windows (with slots and lock state) and locations of one event. */
export async function loadSchedule(
  eventId: string,
  timeZone: string,
): Promise<{ windows: ScheduleWindow[]; locations: ScheduleLocation[]; groups: ScheduleGroup[]; error: boolean }> {
  const supabase = await createClient();
  const [windowsRes, slotsRes, meetingsRes, requestsRes, locationsRes, groupsRes] = await Promise.all([
    supabase
      .from("meeting_windows")
      .select("id, day, start_at, end_at, slot_minutes, breaks")
      .eq("event_id", eventId)
      .order("start_at"),
    supabase.from("slots").select("id, window_id, starts_at, ends_at").eq("event_id", eventId).order("starts_at"),
    supabase.from("meetings").select("slot_id, location_id, status").eq("event_id", eventId),
    supabase.from("meeting_requests").select("slot_id").eq("event_id", eventId),
    supabase
      .from("locations")
      .select("id, name, active, sort_order, reserved_group_id")
      .eq("event_id", eventId)
      .order("sort_order")
      .order("name"),
    supabase.from("attendee_groups").select("id, name").eq("event_id", eventId).order("sort_order").order("name"),
  ]);

  const failed = [windowsRes, slotsRes, meetingsRes, requestsRes, locationsRes, groupsRes].some((r) => r.error);
  if (failed) return { windows: [], locations: [], groups: [], error: true };

  const meetings = meetingsRes.data ?? [];
  const booked = new Set<string>([
    ...meetings.map((m) => m.slot_id),
    ...(requestsRes.data ?? []).map((r) => r.slot_id),
  ]);

  const slotsByWindow = new Map<string, ScheduleSlot[]>();
  for (const s of slotsRes.data ?? []) {
    const list = slotsByWindow.get(s.window_id) ?? [];
    list.push({ id: s.id, startsAt: s.starts_at, endsAt: s.ends_at, booked: booked.has(s.id) });
    slotsByWindow.set(s.window_id, list);
  }

  const windows: ScheduleWindow[] = (windowsRes.data ?? []).map((w) => {
    const slots = slotsByWindow.get(w.id) ?? [];
    return {
      id: w.id,
      day: w.day,
      startAt: w.start_at,
      endAt: w.end_at,
      slotMinutes: w.slot_minutes,
      hasBreaks: Array.isArray(w.breaks) && w.breaks.length > 0,
      breaks: parseBreaks(w.breaks, timeZone),
      slots,
      locked: isWindowLocked(
        slots.map((s) => s.id),
        booked,
      ),
    };
  });

  const groupName = new Map((groupsRes.data ?? []).map((g) => [g.id, g.name]));
  const scheduledByLocation = new Map<string, number>();
  for (const m of meetings) {
    if (m.status === "scheduled") scheduledByLocation.set(m.location_id, (scheduledByLocation.get(m.location_id) ?? 0) + 1);
  }

  const locations: ScheduleLocation[] = (locationsRes.data ?? []).map((l) => ({
    id: l.id,
    name: l.name,
    active: l.active,
    sortOrder: l.sort_order,
    reservedGroupId: l.reserved_group_id,
    reservedGroupName: l.reserved_group_id ? (groupName.get(l.reserved_group_id) ?? null) : null,
    scheduledMeetings: scheduledByLocation.get(l.id) ?? 0,
  }));

  const groups: ScheduleGroup[] = (groupsRes.data ?? []).map((g) => ({ id: g.id, name: g.name }));

  return { windows, locations, groups, error: false };
}
