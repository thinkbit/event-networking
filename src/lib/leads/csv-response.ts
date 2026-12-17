import { CSV_BOM } from "@/lib/domain/csv";
import { leadsCsvHeader, leadsCsvRows } from "@/lib/domain/leads";
import { redactText } from "@/lib/security/redact";

/** Rows asked for per database call: the RPC clamps to 1,000 and the Data API returns at most `max_rows` (1,000). */
export const LEADS_EXPORT_PAGE_SIZE = 1000;
/** Safety stop (1,000 pages = 1,000,000 rows): a bug in paging must end, never loop for ever. */
const MAX_PAGES = 1000;

export const LEADS_EXPORT_FAILED = "The export failed. Please try again.";

export type LeadsPage = { rows: unknown[] } | { error: { code?: string | null } };
export type FetchLeadsPage = (offset: number) => Promise<LeadsPage>;

export function plain(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** True when the browser says this request was not started by our own pages. */
export function isCrossSite(request: Request): boolean {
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
 * Streams the lead CSV: the header and the first page are ready before the response starts (so a
 * refused export is a clean status code), later pages follow as the browser reads. A page that
 * fails mid-way ERRORS the stream, so the download fails instead of ending as a file that looks
 * complete but is cut short. The offset moves by the rows actually received.
 */
export function leadsCsvStream(first: unknown[], fetchPage: FetchLeadsPage): ReadableStream<Uint8Array> {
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
          controller.enqueue(encoder.encode(CSV_BOM + leadsCsvHeader()));
        }
        if (page.length === 0) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(leadsCsvRows(page)));
        offset += page.length;
        if (++pages >= MAX_PAGES) throw new Error("export page limit reached");

        const next = await fetchPage(offset);
        if ("error" in next) throw new Error(`export page failed (${next.error.code ?? "unknown"})`);
        page = next.rows;
      } catch (error) {
        // The SQLSTATE or our own short message only; never the database message or a stack.
        console.error("lead export stream failed", redactText(error instanceof Error ? error.message : "unknown"));
        controller.error(new Error(LEADS_EXPORT_FAILED));
      }
    },
  });
}

export function csvDownload(body: ReadableStream<Uint8Array>, filename: string): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
