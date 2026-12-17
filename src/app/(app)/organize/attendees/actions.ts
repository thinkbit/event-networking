"use server";

import { revalidatePath } from "next/cache";

import { requireOrganizer } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import { canEditEvents } from "@/lib/domain/events";
import { IMPORT_LIMITS, buildImportReport, type ImportReport } from "@/lib/domain/invite-import";
import { loadOrganizerEvent } from "@/lib/organizer/events";
import { loadEventGroups, loadExistingEmails } from "@/lib/organizer/invites";
import { createClient } from "@/lib/supabase/server";

/** Shown problem rows are capped so a large file does not flood the page. */
const MAX_REPORT_ROWS = 200;

export type ImportState = {
  step: "upload" | "review" | "done";
  /** The CSV text, kept between preview and confirm; the confirm step validates it again. */
  csv?: string;
  fileName?: string;
  report?: Omit<ImportReport, "rows" | "toAdd"> & { rows: ImportReport["rows"]; hiddenRows: number };
  added?: number;
  skipped?: number;
  error?: string;
  /** 403 when the caller is not an organizer of the event's org; nothing was read or written. */
  status?: 403;
};

export type JoinCodeState = { ok?: boolean; code?: string; error?: string; status?: 403 };

async function readCsv(formData: FormData): Promise<{ csv: string; fileName: string } | { error: string }> {
  const file = formData.get("file");
  if (file instanceof File && file.size > 0) {
    if (file.size > IMPORT_LIMITS.maxBytes) return { error: "The file is larger than 1 MB. Split it into smaller files." };
    const name = file.name || "upload.csv";
    if (!/\.(csv|txt)$/i.test(name) && !/^(text\/(csv|plain)|application\/vnd\.ms-excel)$/.test(file.type)) {
      return { error: "Upload a .csv file (in Excel or Google Sheets: File → Download → CSV)." };
    }
    return { csv: await file.text(), fileName: name };
  }
  const csv = formData.get("csv")?.toString();
  if (csv) return { csv, fileName: formData.get("fileName")?.toString() || "upload.csv" };
  return { error: "Choose a CSV file to upload." };
}

/** Builds the report for the event's current groups and invite list. */
async function report(eventId: string, csv: string) {
  const [groups, existingEmails] = await Promise.all([loadEventGroups(eventId), loadExistingEmails(eventId)]);
  return buildImportReport(csv, { groups, existingEmails });
}

/**
 * Step 1 (preview) and step 2 (confirm) of the CSV import, in one action so the form keeps its
 * state. Nothing is written until `intent=confirm`; the confirm step rebuilds the report from the
 * same CSV, so rows that became duplicates in the meantime are skipped.
 */
export async function importInvites(prev: ImportState, formData: FormData): Promise<ImportState> {
  await requireOrganizer();
  const intent = formData.get("intent")?.toString();
  if (intent === "reset") return { step: "upload" };

  const found = await loadOrganizerEvent(formData.get("eventId")?.toString() ?? "");
  if (!found) return { step: "upload", error: errorMessage({ code: "NW005" }), status: 403 };
  const eventId = found.event.id;

  const input = await readCsv(formData);
  if ("error" in input) return { step: "upload", error: input.error };

  let result;
  try {
    result = await report(eventId, input.csv);
  } catch {
    return { ...prev, error: "Could not check the file against the invite list. Please try again." };
  }
  if (!result.ok) return { step: "upload", error: result.error };

  if (intent !== "confirm") {
    const shown = result.report.rows.filter((r) => r.status !== "add");
    return {
      step: "review",
      csv: input.csv,
      fileName: input.fileName,
      report: {
        counts: result.report.counts,
        rows: shown.slice(0, MAX_REPORT_ROWS),
        hiddenRows: Math.max(0, shown.length - MAX_REPORT_ROWS),
      },
    };
  }

  const rows = result.report.toAdd.map((r) => ({ name: r.name, email: r.email, company: r.company, group_id: r.groupId }));
  if (rows.length === 0) return { step: "done", added: 0, skipped: result.report.counts.total };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_invites", { event: eventId, rows });
  if (error) {
    const message =
      error.code === "23503"
        ? "An attendee group changed while you were reviewing. Upload the file again."
        : error.code === "23514"
          ? "Some rows are not valid. Upload the file again to see the report."
          : errorMessage(error);
    return { ...prev, error: message, ...(error.code === "NW003" ? { status: 403 as const } : {}) };
  }

  revalidatePath("/organize/attendees");
  return { step: "done", added: data.added, skipped: result.report.counts.total - data.added };
}

/** Gives the event a new join code (owners/admins). The old code stops working at once. */
export async function regenerateJoinCode(_prev: JoinCodeState, formData: FormData): Promise<JoinCodeState> {
  await requireOrganizer();
  const found = await loadOrganizerEvent(formData.get("eventId")?.toString() ?? "");
  if (!found) return { error: errorMessage({ code: "NW005" }), status: 403 };
  if (!canEditEvents(found.role)) return { error: "Only owners and admins can regenerate the join code.", status: 403 };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("regenerate_join_code", { event: found.event.id });
  if (error) return { error: errorMessage(error), ...(error.code === "NW003" ? { status: 403 as const } : {}) };

  revalidatePath("/organize/attendees");
  revalidatePath(`/organize/events/${found.event.id}`);
  return { ok: true, code: data };
}
