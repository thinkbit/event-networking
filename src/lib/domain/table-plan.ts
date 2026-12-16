/**
 * Printable table plan (NET-05-5): for one event day, every slot with every location and the meeting
 * held there. Pure, no I/O. The page reads slots, locations and meetings through RLS and
 * event_meetings() (which never returns emails); this module only arranges them.
 *
 * Privacy: a plan entry carries a person's name and company only. Never add an email, badge code or
 * any other contact detail: the plan is printed and left on tables.
 */
import { z } from "zod";

import { isIsoDate } from "./events";
import { formatSlotLabel, type TimeRange } from "./slots";

export type PlanSlot = { id: string; startsAt: string; endsAt: string };

export type PlanLocation = {
  id: string;
  name: string;
  active: boolean;
  sortOrder: number;
  reservedGroupName: string | null;
};

export type PlanPerson = { name: string; company: string | null };

export type PlanMeetingStatus = "scheduled" | "held" | "no_show" | "cancelled";

export type PlanMeeting = {
  id: string;
  slotId: string;
  locationId: string;
  status: PlanMeetingStatus;
  a: PlanPerson;
  b: PlanPerson;
};

export type PlanEntry = {
  location: PlanLocation;
  /** Null when the location is free in this slot. */
  meeting: { id: string; status: Exclude<PlanMeetingStatus, "cancelled">; people: [PlanPerson, PlanPerson] } | null;
};

export type PlanRow = { slot: PlanSlot; label: string; entries: PlanEntry[] };

export type TablePlan = {
  rows: PlanRow[];
  /** Meetings on the plan (cancelled ones are left out). */
  meetingCount: number;
  /** Active locations of the event (free tables are listed for these). */
  locationCount: number;
};

const byLocationOrder = (a: PlanLocation, b: PlanLocation) =>
  a.sortOrder - b.sortOrder || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

/** Keeps a person to the two fields a plan may show (defensive: callers pass wider rows). */
function planPerson(p: PlanPerson): PlanPerson {
  return { name: p.name, company: p.company };
}

/**
 * Builds the plan of one day: slots in time order; in each slot the active locations (in their sort
 * order) and any inactive location that still hosts a meeting then, each with its meeting or free.
 * Cancelled meetings are not on the plan. `includeFree: false` lists only locations with a meeting.
 */
export function buildTablePlan(
  slots: readonly PlanSlot[],
  locations: readonly PlanLocation[],
  meetings: readonly PlanMeeting[],
  options: { timeZone: string; includeFree?: boolean },
): TablePlan {
  const includeFree = options.includeFree ?? true;
  const live = meetings.filter((m) => m.status !== "cancelled");
  const bySlotLocation = new Map(live.map((m) => [`${m.slotId}|${m.locationId}`, m]));
  const sortedLocations = [...locations].sort(byLocationOrder);
  const sortedSlots = [...slots].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const slotIds = new Set(sortedSlots.map((s) => s.id));

  const rows: PlanRow[] = sortedSlots.map((slot) => {
    const entries: PlanEntry[] = [];
    for (const location of sortedLocations) {
      const m = bySlotLocation.get(`${slot.id}|${location.id}`);
      if (!m && (!includeFree || !location.active)) continue;
      entries.push({
        location,
        meeting: m
          ? {
              id: m.id,
              status: m.status as Exclude<PlanMeetingStatus, "cancelled">,
              people: [planPerson(m.a), planPerson(m.b)],
            }
          : null,
      });
    }
    const range: TimeRange = { startsAt: new Date(slot.startsAt), endsAt: new Date(slot.endsAt) };
    return { slot, label: formatSlotLabel(range, options.timeZone), entries };
  });

  return {
    rows,
    meetingCount: live.filter((m) => slotIds.has(m.slotId)).length,
    locationCount: locations.filter((l) => l.active).length,
  };
}

/** "Sample Attendee 01, Sample Retail Corp" (name only when there is no company). */
export function formatPlanPerson(p: PlanPerson): string {
  const company = p.company?.trim();
  return company ? `${p.name}, ${company}` : p.name;
}

export const PLAN_STATUS_LABELS: Record<Exclude<PlanMeetingStatus, "cancelled">, string> = {
  scheduled: "Scheduled",
  held: "Held",
  no_show: "No-show",
};

/**
 * Which day the plan shows: the requested day if it is an event day, else the first event day that
 * has slots, else the first event day. Null for an event without days.
 */
export function pickPlanDay(
  requested: string | null | undefined,
  days: readonly string[],
  daysWithSlots: readonly string[],
): string | null {
  if (requested && days.includes(requested)) return requested;
  return days.find((d) => daysWithSlots.includes(d)) ?? days[0] ?? null;
}

/** Search params of /organize/schedule/plan. Bad values are dropped, never an error page. */
export const tablePlanQuery = z.object({
  event: z.uuid().nullish().catch(null),
  day: z
    .string()
    .refine(isIsoDate)
    .nullish()
    .catch(null),
  free: z.enum(["show", "hide"]).catch("show"),
});

export type TablePlanQuery = z.output<typeof tablePlanQuery>;

/** Link to the plan of `day` (keeps the event and the free-tables choice). */
export function tablePlanHref(eventId: string, day: string, free: "show" | "hide" = "show"): string {
  const params = new URLSearchParams({ event: eventId, day });
  if (free === "hide") params.set("free", "hide");
  return `/organize/schedule/plan?${params.toString()}`;
}
