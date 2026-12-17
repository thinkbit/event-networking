import { parseMeetingRows } from "@/lib/domain/meetings";
import type { PlanLocation, PlanMeeting, PlanSlot } from "@/lib/domain/table-plan";
import { createClient } from "@/lib/supabase/server";

/**
 * Server-side data for the printable table plan (NET-05-5). Slots and locations are read through
 * RLS; meetings come from networking.event_meetings(), which re-checks can_manage_event() and returns
 * names and companies only (no emails, no badge codes).
 */

/** event_meetings() returns at most 200 rows per call; a day has at most a few thousand meetings. */
const PAGE = 200;
const MAX_PAGES = 50;

export type TablePlanData =
  | { ok: true; day: string | null; slots: PlanSlot[]; locations: PlanLocation[]; meetings: PlanMeeting[] }
  | { ok: false; forbidden: boolean };

/**
 * The plan data of one day. `chooseDay` gets the days that have meeting windows and returns the day
 * to show (see pickPlanDay), so the page needs one round of reads.
 */
export async function loadTablePlan(
  eventId: string,
  chooseDay: (daysWithSlots: string[]) => string | null,
): Promise<TablePlanData> {
  const supabase = await createClient();
  const [windowsRes, locationsRes, groupsRes] = await Promise.all([
    supabase.from("meeting_windows").select("id, day").eq("event_id", eventId),
    supabase
      .from("locations")
      .select("id, name, active, sort_order, reserved_group_id")
      .eq("event_id", eventId)
      .order("sort_order")
      .order("name"),
    supabase.from("attendee_groups").select("id, name").eq("event_id", eventId),
  ]);
  if (windowsRes.error || locationsRes.error || groupsRes.error) return { ok: false, forbidden: false };

  const windows = windowsRes.data ?? [];
  const day = chooseDay([...new Set(windows.map((w) => w.day))].sort());
  const groupName = new Map((groupsRes.data ?? []).map((g) => [g.id, g.name]));
  const locations: PlanLocation[] = (locationsRes.data ?? []).map((l) => ({
    id: l.id,
    name: l.name,
    active: l.active,
    sortOrder: l.sort_order,
    reservedGroupName: l.reserved_group_id ? (groupName.get(l.reserved_group_id) ?? null) : null,
  }));

  const windowIds = day ? windows.filter((w) => w.day === day).map((w) => w.id) : [];
  if (!day || windowIds.length === 0) return { ok: true, day, slots: [], locations, meetings: [] };

  const slotsRes = await supabase
    .from("slots")
    .select("id, starts_at, ends_at")
    .eq("event_id", eventId)
    .in("window_id", windowIds)
    .order("starts_at");
  if (slotsRes.error) return { ok: false, forbidden: false };
  const slots: PlanSlot[] = (slotsRes.data ?? []).map((s) => ({ id: s.id, startsAt: s.starts_at, endsAt: s.ends_at }));

  // Slots of one event never overlap (exclusion constraint), so a start time names one slot.
  const slotByStart = new Map(slots.map((s) => [Date.parse(s.startsAt), s.id]));
  const meetings: PlanMeeting[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await supabase.rpc("event_meetings", {
      p_event: eventId,
      p_day: day,
      p_limit: PAGE,
      p_offset: page * PAGE,
    });
    if (error) return { ok: false, forbidden: error.code === "NW003" };
    let parsed: ReturnType<typeof parseMeetingRows>;
    try {
      parsed = parseMeetingRows(data);
    } catch {
      return { ok: false, forbidden: false };
    }
    for (const row of parsed.rows) {
      const slotId = slotByStart.get(Date.parse(row.startsAt));
      if (!slotId) continue;
      meetings.push({
        id: row.id,
        slotId,
        locationId: row.locationId,
        status: row.status,
        a: { name: row.a.name, company: row.a.company },
        b: { name: row.b.name, company: row.b.company },
      });
    }
    if (parsed.rows.length < PAGE) break;
  }

  return { ok: true, day, slots, locations, meetings };
}
