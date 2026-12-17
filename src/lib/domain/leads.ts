/**
 * Sponsor lead reports (NET-08-5). Pure functions, no I/O.
 *
 * A sponsor or exhibitor is a joined attendee in a group named Sponsor(s) / Exhibitor(s)
 * (networking._is_sponsor_group). Their LEADS are the people they scanned (badge QR) or met (a
 * meeting marked held). The rows come from the RPCs networking.sponsor_lead_summary / sponsor_leads /
 * export_sponsor_leads: a contact note is in a row only when the sponsor chose to share it, and no
 * row has an email address, so neither can end up on screen or in the CSV.
 */
import { z } from "zod";

import type { LeadMetVia } from "@/lib/supabase/types";
import { csvBody, toCsv, type CsvValue } from "./csv";

export const LEADS_PAGE_SIZE = 25;
const MAX_PAGE = 10_000;

export const LEAD_MET_VIA = ["scanned", "meeting", "both"] as const satisfies readonly LeadMetVia[];

/** Short wording for tables, with the same words in the CSV. */
export const LEAD_MET_VIA_LABEL: Record<LeadMetVia, string> = {
  scanned: "Scanned",
  meeting: "Met (meeting held)",
  both: "Scanned and met",
};

/** Same rule as networking._is_sponsor_group(): the group name decides, any case. */
export function isSponsorGroupName(name: string | null | undefined): boolean {
  return ["sponsor", "sponsors", "exhibitor", "exhibitors"].includes((name ?? "").trim().toLowerCase());
}

// ---------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------
export type Lead = {
  id: string;
  name: string;
  jobTitle: string | null;
  company: string | null;
  metVia: LeadMetVia;
  /** The note the sponsor chose to share; null when there is none or it is private. */
  sharedNote: string | null;
};

export type SponsorSummary = {
  id: string;
  name: string;
  company: string | null;
  groupName: string;
  leads: number;
  scanned: number;
  met: number;
  sharedNotes: number;
};

const count = z.coerce.number().int().min(0);

const leadRowSchema = z.object({
  lead_id: z.uuid(),
  name: z.string(),
  job_title: z.string().nullable(),
  company: z.string().nullable(),
  met_via: z.enum(LEAD_MET_VIA),
  shared_note: z.string().nullable(),
  total: count,
});

const summaryRowSchema = z.object({
  sponsor_id: z.uuid(),
  name: z.string(),
  company: z.string().nullable(),
  group_name: z.string(),
  leads: count,
  scanned: count,
  met: count,
  shared_notes: count,
});

/** Validates the sponsor_leads result. `total` counts all pages. */
export function parseLeadRows(data: unknown): { rows: Lead[]; total: number } {
  const parsed = z.array(leadRowSchema).parse(data);
  return {
    total: parsed[0]?.total ?? 0,
    rows: parsed.map((r) => ({
      id: r.lead_id,
      name: r.name,
      jobTitle: r.job_title,
      company: r.company,
      metVia: r.met_via,
      sharedNote: r.shared_note,
    })),
  };
}

/** Validates the sponsor_lead_summary result. */
export function parseSponsorSummaries(data: unknown): SponsorSummary[] {
  return z
    .array(summaryRowSchema)
    .parse(data)
    .map((r) => ({
      id: r.sponsor_id,
      name: r.name,
      company: r.company,
      groupName: r.group_name,
      leads: r.leads,
      scanned: r.scanned,
      met: r.met,
      sharedNotes: r.shared_notes,
    }));
}

/** "Acme Co. (Sample Attendee 05)" style label; the company first, the person when there is none. */
export function sponsorLabel(s: Pick<SponsorSummary, "name" | "company">): string {
  return s.company?.trim() ? s.company.trim() : s.name;
}

// ---------------------------------------------------------------------------------------------
// Query string (?event=&page=)
// ---------------------------------------------------------------------------------------------
type RawParams = Record<string, string | string[] | undefined>;

const uuidSchema = z.uuid();
const pageSchema = z.coerce.number().int().min(1).max(MAX_PAGE);

function single(raw: RawParams, key: string): string | undefined {
  const value = raw[key];
  return typeof value === "string" ? value.trim() : undefined;
}

/** Event id (only a request: the page checks it against the caller's events) and page; invalid values are ignored. */
export function parseLeadsQuery(raw: RawParams): { eventId: string | null; page: number } {
  const event = uuidSchema.safeParse(single(raw, "event"));
  const page = pageSchema.safeParse(single(raw, "page"));
  return { eventId: event.success ? event.data.toLowerCase() : null, page: page.success ? page.data : 1 };
}

export function leadsHref(eventId: string, sponsorId: string, page = 1): string {
  const params = new URLSearchParams({ event: eventId });
  if (page > 1) params.set("page", String(page));
  return `/organize/leads/${sponsorId}?${params.toString()}`;
}

// ---------------------------------------------------------------------------------------------
// CSV: name, job title, company, how met, shared note. Never an email address.
// ---------------------------------------------------------------------------------------------
export type LeadExportRow = {
  name: string;
  job_title: string | null;
  company: string | null;
  met_via: LeadMetVia;
  shared_note: string | null;
};

const HEADERS = ["Name", "Job title", "Company", "How met", "Shared note"] as const;

const cells = (r: LeadExportRow): CsvValue[] => [
  r.name,
  r.job_title,
  r.company,
  LEAD_MET_VIA_LABEL[r.met_via] ?? "",
  r.shared_note,
];

export function leadsCsv(rows: readonly LeadExportRow[]): string {
  return toCsv(HEADERS, rows.map(cells));
}

/** Streaming form: the header once, then the lines of each page. `leadsCsvHeader() + leadsCsvRows(all)` equals `leadsCsv(all)`. */
export function leadsCsvHeader(): string {
  return toCsv(HEADERS, []);
}

export function leadsCsvRows(rows: readonly unknown[]): string {
  return csvBody(HEADERS.length, (rows as LeadExportRow[]).map(cells));
}

function slug(text: string, fallback: string): string {
  return (
    text
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || fallback
  );
}

/** "sample-business-expo-2026-leads-sample-cloud-sponsor-2026-12-09.csv": safe ASCII, no path characters. */
export function leadsFilename(eventName: string, sponsor: string, day: string): string {
  const safeDay = /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : "export";
  return `${slug(eventName, "event")}-leads-${slug(sponsor, "sponsor")}-${safeDay}.csv`;
}
