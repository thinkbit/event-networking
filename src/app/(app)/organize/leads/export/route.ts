import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { leadsFilename, sponsorLabel } from "@/lib/domain/leads";
import { localDay } from "@/lib/domain/slots";
import {
  csvDownload,
  isCrossSite,
  LEADS_EXPORT_FAILED,
  LEADS_EXPORT_PAGE_SIZE,
  leadsCsvStream,
  plain,
  type LeadsPage,
} from "@/lib/leads/csv-response";
import { loadSponsorSummaries } from "@/lib/leads/queries";
import { loadOrganizerEvent } from "@/lib/organizer/events";
import { createClient } from "@/lib/supabase/server";

// Per-user data and a write (the audit row): never cache.
export const dynamic = "force-dynamic";

const idSchema = z.uuid();

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** One page of the sponsor's lead CSV. The page at offset 0 also writes the audit row, inside the RPC. */
async function fetchLeadsPage(supabase: Supabase, eventId: string, sponsorId: string, offset: number): Promise<LeadsPage> {
  const { data, error } = await supabase.rpc("export_sponsor_leads", {
    p_event: eventId,
    p_sponsor: sponsorId,
    p_limit: LEADS_EXPORT_PAGE_SIZE,
    p_offset: offset,
  });
  if (error) return { error };
  if (!Array.isArray(data)) return { error: { code: "invalid_rows" } };
  return { rows: data };
}

/**
 * POST /organize/leads/export with the form fields `event` and `sponsor` (an attendee id): one
 * sponsor's leads as CSV (name, job title, company, how met, shared note; never an email address).
 * POST (not GET) because every export writes an audit row. Owners and admins only; the RPC
 * enforces it again. Every failure is a fixed plain-text message.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    // Same-origin only (defense in depth on top of SameSite).
    if (isCrossSite(request)) return plain(403, "Cross-site requests are not allowed.");

    let eventId: string | undefined;
    let sponsorId: string | undefined;
    try {
      const form = await request.formData();
      const event = idSchema.safeParse(form.get("event"));
      const sponsor = idSchema.safeParse(form.get("sponsor"));
      eventId = event.success ? event.data : undefined;
      sponsorId = sponsor.success ? sponsor.data : undefined;
    } catch {
      eventId = undefined;
    }
    if (!eventId || !sponsorId) return plain(400, "Choose an event and a sponsor to export.");

    const user = await getCurrentUser();
    if (!user) return plain(401, "Sign in to export.");
    if (!user.isOrganizer) return plain(403, "You are not allowed to export this event.");

    const found = await loadOrganizerEvent(eventId);
    if (!found || (found.role !== "owner" && found.role !== "admin")) {
      return plain(403, "Only organization owners and admins can export event data.");
    }

    const supabase = await createClient();
    const fetchPage = (offset: number) => fetchLeadsPage(supabase, found.event.id, sponsorId, offset);
    const first = await fetchPage(0);
    if ("error" in first) {
      if (first.error.code === "NW003") return plain(403, "You are not allowed to export this event.");
      if (first.error.code === "22023") return plain(404, "That sponsor or exhibitor was not found.");
      console.error("lead export failed", first.error.code);
      return plain(500, LEADS_EXPORT_FAILED);
    }

    // The file name says which sponsor (best effort: the export itself already succeeded).
    const summaries = await loadSponsorSummaries(found.event.id);
    const sponsor = summaries.ok ? summaries.sponsors.find((s) => s.id === sponsorId) : undefined;
    const filename = leadsFilename(
      found.event.name,
      sponsor ? sponsorLabel(sponsor) : "sponsor",
      localDay(new Date(), found.event.timeZone),
    );
    return csvDownload(leadsCsvStream(first.rows, fetchPage), filename);
  } catch (error) {
    // Only the error's class name: a message could carry SQL, ids or paths.
    console.error("lead export failed", error instanceof Error ? error.name : "unknown");
    return plain(500, LEADS_EXPORT_FAILED);
  }
}
