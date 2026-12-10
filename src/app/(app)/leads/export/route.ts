import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { loadMyAttendances } from "@/lib/attendee/attendance";
import { leadsFilename } from "@/lib/domain/leads";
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
import { createClient } from "@/lib/supabase/server";

// Per-user data and a write (the audit row): never cache.
export const dynamic = "force-dynamic";

const eventIdSchema = z.uuid();

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * One page of the caller's OWN lead CSV: no sponsor id is sent, so the database resolves "me" from
 * the session and nobody can ask for someone else's leads through this route.
 */
async function fetchOwnLeadsPage(supabase: Supabase, eventId: string, offset: number): Promise<LeadsPage> {
  const { data, error } = await supabase.rpc("export_sponsor_leads", {
    p_event: eventId,
    p_sponsor: null,
    p_limit: LEADS_EXPORT_PAGE_SIZE,
    p_offset: offset,
  });
  if (error) return { error };
  if (!Array.isArray(data)) return { error: { code: "invalid_rows" } };
  return { rows: data };
}

/**
 * POST /leads/export with the form field `event`: the signed-in sponsor or exhibitor downloads their
 * own leads (name, job title, company, how met, and only the notes they chose to share). POST because
 * an export writes an audit row. Anyone who is not a sponsor of that event gets a 403 from the database.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    if (isCrossSite(request)) return plain(403, "Cross-site requests are not allowed.");

    let eventId: string | undefined;
    try {
      const form = await request.formData();
      const parsed = eventIdSchema.safeParse(form.get("event"));
      eventId = parsed.success ? parsed.data : undefined;
    } catch {
      eventId = undefined;
    }
    if (!eventId) return plain(400, "Choose an event to export.");

    const user = await getCurrentUser();
    if (!user) return plain(401, "Sign in to export.");

    const supabase = await createClient();
    const fetchPage = (offset: number) => fetchOwnLeadsPage(supabase, eventId, offset);
    const first = await fetchPage(0);
    if ("error" in first) {
      if (first.error.code === "NW003" || first.error.code === "22023") {
        return plain(403, "Only sponsors and exhibitors can download a lead list, and only their own.");
      }
      console.error("own lead export failed", first.error.code);
      return plain(500, LEADS_EXPORT_FAILED);
    }

    // File name from the caller's own attendance (best effort).
    let filename = leadsFilename("event", "my", localDay(new Date(), "Asia/Manila"));
    try {
      const mine = (await loadMyAttendances()).find((a) => a.event.id === eventId);
      if (mine) {
        filename = leadsFilename(
          mine.event.name,
          mine.profile.company?.trim() || mine.profile.name,
          localDay(new Date(), mine.event.timeZone),
        );
      }
    } catch {
      // keep the generic name
    }
    return csvDownload(leadsCsvStream(first.rows, fetchPage), filename);
  } catch (error) {
    console.error("own lead export failed", error instanceof Error ? error.name : "unknown");
    return plain(500, LEADS_EXPORT_FAILED);
  }
}
