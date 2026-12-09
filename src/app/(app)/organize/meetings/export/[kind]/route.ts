import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { CSV_BOM } from "@/lib/domain/csv";
import {
  attendeesCsv,
  exportFilename,
  feedbackCsv,
  isExportKind,
  meetingsCsv,
  type ExportKind,
} from "@/lib/domain/exports";
import { localDay } from "@/lib/domain/slots";
import { loadOrganizerEvent } from "@/lib/organizer/events";
import { createClient } from "@/lib/supabase/server";

// Per-user data and a write (the audit row): never cache.
export const dynamic = "force-dynamic";

const eventIdSchema = z.uuid();

function plain(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** Runs the export RPC (which checks the caller and writes the audit_log row) and builds the CSV. */
async function buildCsv(
  kind: ExportKind,
  eventId: string,
  timeZone: string,
): Promise<{ csv: string } | { error: { code?: string | null } }> {
  const supabase = await createClient();
  if (kind === "attendees") {
    const { data, error } = await supabase.rpc("export_attendees", { p_event: eventId });
    return error ? { error } : { csv: attendeesCsv(data ?? [], timeZone) };
  }
  if (kind === "meetings") {
    const { data, error } = await supabase.rpc("export_meetings", { p_event: eventId });
    return error ? { error } : { csv: meetingsCsv(data ?? [], timeZone) };
  }
  const { data, error } = await supabase.rpc("export_feedback", { p_event: eventId });
  return error ? { error } : { csv: feedbackCsv(data ?? [], timeZone) };
}

/**
 * POST /organize/meetings/export/<attendees|meetings|feedback> with the form field `event`.
 * POST (not GET) because every export writes an audit row: a link or a prefetch must not do that,
 * and the session cookie is not sent on cross-site POSTs (SameSite=Lax). Owners and admins only;
 * the RPC enforces it again and logs who exported what.
 */
export async function POST(request: Request, ctx: RouteContext<"/organize/meetings/export/[kind]">): Promise<Response> {
  const { kind } = await ctx.params;
  if (!isExportKind(kind)) return plain(404, "Unknown export.");

  // Same-origin only (defense in depth on top of SameSite).
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host && new URL(origin).host !== host) return plain(403, "Cross-site requests are not allowed.");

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
  if (!user.isOrganizer) return plain(403, "You are not allowed to export this event.");

  const found = await loadOrganizerEvent(eventId);
  if (!found || (found.role !== "owner" && found.role !== "admin")) {
    return plain(403, "Only organization owners and admins can export event data.");
  }

  const result = await buildCsv(kind, found.event.id, found.event.timeZone);
  if ("error" in result) {
    if (result.error.code === "NW003") return plain(403, "You are not allowed to export this event.");
    console.error("export failed", kind, result.error.code);
    return plain(500, "The export failed. Please try again.");
  }

  const filename = exportFilename(kind, found.event.name, localDay(new Date(), found.event.timeZone));
  return new Response(CSV_BOM + result.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
