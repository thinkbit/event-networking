import type { ReportReason, ReportStatus } from "@/lib/domain/reports";
import { createClient } from "@/lib/supabase/server";
import type { AttendeeStatus } from "@/lib/supabase/types";

/** A person named in a report. Name, company and title only: no email, badge code or user id. */
export type ReportParty = {
  id: string;
  name: string;
  company: string | null;
  jobTitle: string | null;
  status: AttendeeStatus;
};

export type ReportListItem = {
  id: string;
  reason: ReportReason;
  details: string | null;
  status: ReportStatus;
  organizerNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  reporter: ReportParty;
  reported: ReportParty;
};

/** Upper bound for one event's report list; the queue is filtered by status first. */
export const REPORT_LIST_LIMIT = 500;

const GONE: Omit<ReportParty, "id"> = { name: "Unknown attendee", company: null, jobTitle: null, status: "removed" };

/**
 * Reports of one event, newest first, with the names of both people. RLS: only managers of the event
 * (and read-only platform admins) can read attendee_reports; callers must sit behind requireOrganizer().
 * Reporters are shown to organizers on purpose (they follow up), never to the reported person.
 */
export async function loadReports(
  eventId: string,
  status: ReportStatus | "all",
): Promise<{ items: ReportListItem[]; counts: Record<ReportStatus | "all", number> }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("attendee_reports")
    .select("id, reporter_attendee_id, reported_attendee_id, reason, details, status, organizer_note, created_at, reviewed_at")
    .eq("event_id", eventId)
    .order("created_at", { ascending: false })
    .limit(REPORT_LIST_LIMIT);
  if (error) throw new Error("Could not load the reports.");
  const rows = data ?? [];

  const counts: Record<ReportStatus | "all", number> = { all: rows.length, open: 0, dismissed: 0, actioned: 0 };
  for (const row of rows) counts[row.status] += 1;

  const shown = status === "all" ? rows : rows.filter((row) => row.status === status);
  const ids = [...new Set(shown.flatMap((row) => [row.reporter_attendee_id, row.reported_attendee_id]))];
  const parties = new Map<string, ReportParty>();
  if (ids.length > 0) {
    const { data: people, error: peopleError } = await supabase
      .from("attendees")
      .select("id, name, company, job_title, status")
      .eq("event_id", eventId)
      .in("id", ids);
    if (peopleError) throw new Error("Could not load the people in the reports.");
    for (const p of people ?? []) {
      parties.set(p.id, { id: p.id, name: p.name, company: p.company, jobTitle: p.job_title, status: p.status });
    }
  }
  const party = (id: string): ReportParty => parties.get(id) ?? { id, ...GONE };

  return {
    counts,
    items: shown.map((row) => ({
      id: row.id,
      reason: row.reason,
      details: row.details,
      status: row.status,
      organizerNote: row.organizer_note,
      createdAt: row.created_at,
      reviewedAt: row.reviewed_at,
      reporter: party(row.reporter_attendee_id),
      reported: party(row.reported_attendee_id),
    })),
  };
}
