import { errorMessage } from "@/lib/domain/errors";
import {
  LEADS_PAGE_SIZE,
  parseLeadRows,
  parseSponsorSummaries,
  type Lead,
  type SponsorSummary,
} from "@/lib/domain/leads";
import { createClient } from "@/lib/supabase/server";

export type SponsorsResult =
  | { ok: true; sponsors: SponsorSummary[] }
  | { ok: false; forbidden: boolean; message: string };

/**
 * The sponsors and exhibitors of an event with their lead counts (any org role). The database
 * (networking.sponsor_lead_summary) re-checks that the caller manages the event.
 */
export async function loadSponsorSummaries(eventId: string): Promise<SponsorsResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("sponsor_lead_summary", { p_event: eventId });
  if (error) return { ok: false, forbidden: error.code === "NW003", message: errorMessage(error) };
  try {
    return { ok: true, sponsors: parseSponsorSummaries(data) };
  } catch {
    return { ok: false, forbidden: false, message: "The sponsor list returned unexpected data." };
  }
}

export type LeadsResult =
  | { ok: true; rows: Lead[]; total: number }
  /** `notSponsor`: the id is not a sponsor/exhibitor of this event (organizer) . `forbidden`: not allowed to read these leads. */
  | { ok: false; forbidden: boolean; notSponsor: boolean; message: string };

/**
 * One page of a sponsor's leads. `sponsorId` is an attendee id for an organizer, or null for "my
 * own leads" (a sponsor reading their own list). networking.sponsor_leads decides who may read
 * which list; the browser never receives more than one page.
 */
export async function loadLeads(eventId: string, sponsorId: string | null, page: number): Promise<LeadsResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("sponsor_leads", {
    p_event: eventId,
    p_sponsor: sponsorId,
    p_limit: LEADS_PAGE_SIZE,
    p_offset: (page - 1) * LEADS_PAGE_SIZE,
  });
  if (error) {
    return {
      ok: false,
      forbidden: error.code === "NW003",
      notSponsor: error.code === "22023",
      message: errorMessage(error),
    };
  }
  try {
    return { ok: true, ...parseLeadRows(data) };
  } catch {
    return { ok: false, forbidden: false, notSponsor: false, message: "The lead list returned unexpected data." };
  }
}

/** A sponsor's own saved contacts among `leadIds` (RLS: the owner only), to show and share their notes. */
export type MyContactNote = { id: string; leadId: string; note: string | null; shared: boolean };

export async function loadMyContactNotes(
  eventId: string,
  myAttendeeId: string,
  leadIds: readonly string[],
): Promise<MyContactNote[]> {
  if (leadIds.length === 0) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("contacts")
    .select("id, contact_attendee_id, note, note_shared")
    .eq("event_id", eventId)
    .eq("owner_attendee_id", myAttendeeId)
    .in("contact_attendee_id", [...leadIds]);
  if (error) throw new Error("Could not load your contacts.");
  return (data ?? []).map((row) => ({
    id: row.id,
    leadId: row.contact_attendee_id,
    note: row.note,
    shared: row.note_shared,
  }));
}
