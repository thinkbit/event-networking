import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { CSV_BOM } from "@/lib/domain/csv";
import { csvHeader, csvRows, exportFilename, isExportKind, type ExportKind } from "@/lib/domain/exports";
import { localDay } from "@/lib/domain/slots";
import { loadOrganizerEvent } from "@/lib/organizer/events";
import { redactText } from "@/lib/security/redact";
import { createClient } from "@/lib/supabase/server";

// Per-user data and a write (the audit row): never cache.
export const dynamic = "force-dynamic";

const eventIdSchema = z.uuid();

/**
 * Rows asked for per database call. The export RPCs clamp to 1,000 and the Data API returns at most
 * `max_rows` (1,000, supabase/config.jsonc) per call, so a bigger event is read page by page.
 */
const PAGE_SIZE = 1000;
/** Safety stop (1,000 pages = 1,000,000 rows): a bug in paging must end, never loop for ever. */
const MAX_PAGES = 1000;

const FAILED = "The export failed. Please try again.";

function plain(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Page = { rows: unknown[] } | { error: { code?: string | null } };

/**
 * One page of an export. The page that starts at offset 0 also writes the audit_log row (inside the
 * RPC, in the same transaction as the read), so one export is one audit row however many pages it takes.
 */
async function fetchPage(supabase: Supabase, kind: ExportKind, eventId: string, offset: number): Promise<Page> {
  const args = { p_event: eventId, p_limit: PAGE_SIZE, p_offset: offset };
  const { data, error } =
    kind === "attendees"
      ? await supabase.rpc("export_attendees", args)
      : kind === "meetings"
        ? await supabase.rpc("export_meetings", args)
        : await supabase.rpc("export_feedback", args);
  if (error) return { error };
  if (!Array.isArray(data)) return { error: { code: "invalid_rows" } };
  return { rows: data };
}

/**
 * Streams the CSV: the header and the first page are ready before the response starts (so a refused
 * or failed export is a clean status code), the later pages follow as the browser reads. A page that
 * fails mid-way ERRORS the stream, so the download fails instead of ending as a file that looks
 * complete but is cut short. The loop stops at the first empty page and moves on by the rows it
 * actually received, so it also works when the API returns fewer rows per call than asked.
 */
function csvStream(supabase: Supabase, kind: ExportKind, eventId: string, timeZone: string, first: unknown[]) {
  const encoder = new TextEncoder();
  let page = first;
  let offset = 0;
  let pages = 0;
  let started = false;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (!started) {
          started = true;
          controller.enqueue(encoder.encode(CSV_BOM + csvHeader(kind, timeZone)));
        }
        if (page.length === 0) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(csvRows(kind, page, timeZone)));
        offset += page.length;
        if (++pages >= MAX_PAGES) throw new Error("export page limit reached");

        const next = await fetchPage(supabase, kind, eventId, offset);
        if ("error" in next) throw new Error(`export page failed (${next.error.code ?? "unknown"})`);
        page = next.rows;
      } catch (error) {
        // Log the SQLSTATE or our own short message only; never the database message or a stack.
        console.error("export stream failed", kind, redactText(error instanceof Error ? error.message : "unknown"));
        controller.error(new Error(FAILED));
      }
    },
  });
}

/** True when the browser says this request was not started by our own pages. */
function isCrossSite(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return true;

  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("host");
  try {
    return !host || new URL(origin).host !== host;
  } catch {
    // `Origin: null` (sandboxed frames, some redirects) or anything else that is not a URL.
    return true;
  }
}

/**
 * POST /organize/meetings/export/<attendees|meetings|feedback> with the form field `event`.
 * POST (not GET) because every export writes an audit row: a link or a prefetch must not do that,
 * and the session cookie is not sent on cross-site POSTs (SameSite=Lax). Owners and admins only;
 * the RPC enforces it again and logs who exported what. Every failure is a fixed plain-text message.
 */
export async function POST(request: Request, ctx: RouteContext<"/organize/meetings/export/[kind]">): Promise<Response> {
  try {
    const { kind } = await ctx.params;
    if (!isExportKind(kind)) return plain(404, "Unknown export.");

    // Same-origin only (defense in depth on top of SameSite).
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
    if (!user.isOrganizer) return plain(403, "You are not allowed to export this event.");

    const found = await loadOrganizerEvent(eventId);
    if (!found || (found.role !== "owner" && found.role !== "admin")) {
      return plain(403, "Only organization owners and admins can export event data.");
    }

    const supabase = await createClient();
    const first = await fetchPage(supabase, kind, found.event.id, 0);
    if ("error" in first) {
      if (first.error.code === "NW003") return plain(403, "You are not allowed to export this event.");
      console.error("export failed", kind, first.error.code);
      return plain(500, FAILED);
    }

    const filename = exportFilename(kind, found.event.name, localDay(new Date(), found.event.timeZone));
    return new Response(csvStream(supabase, kind, found.event.id, found.event.timeZone, first.rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    // Only the error's class name: a message could carry SQL, ids or paths.
    console.error("export failed", error instanceof Error ? error.name : "unknown");
    return plain(500, FAILED);
  }
}
