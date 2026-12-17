/**
 * Attendee invite import (NET-01-2): CSV parsing, header mapping, the validation report shown
 * before confirming, and invite-list search/filter. Pure functions, no I/O.
 * The database checks again: import_invites() skips emails already in the event and the attendees
 * constraints reject invalid rows.
 */
import { z } from "zod";

import type { AttendeeStatus } from "@/lib/supabase/types";

export const IMPORT_LIMITS = {
  maxBytes: 1024 * 1024,
  maxRows: 2000,
  name: 200,
  company: 200,
} as const;

// ------------------------------------------------------------------------------------------
// CSV
// ------------------------------------------------------------------------------------------

/** One parsed CSV record with the file line it starts on (1-based). */
export type CsvRow = { line: number; cells: string[] };

/**
 * Parses CSV text (RFC 4180: comma separated, "quoted" fields with "" for a quote, CRLF or LF
 * line ends, optional UTF-8 BOM) and keeps each record's starting line, so reports point at the
 * right line even when the file has blank lines or line breaks inside quotes. Blank lines and
 * records whose cells are all blank (",,," from spreadsheets) are skipped. Throws on an
 * unterminated quote.
 */
export function parseCsvRows(text: string): CsvRow[] {
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: CsvRow[] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let rowLine = 1;
  let i = 0;

  const endRow = () => {
    row.push(field);
    field = "";
    if (row.some((cell) => cell.trim() !== "")) rows.push({ line: rowLine, cells: row });
    row = [];
  };

  while (i < input.length) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      if (ch === "\n" || (ch === "\r" && input[i + 1] !== "\n")) line++;
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field.trim() === "") {
      field = "";
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      endRow();
      if (ch === "\r" && input[i + 1] === "\n") i++;
      line++;
      rowLine = line;
    } else {
      field += ch;
    }
    i++;
  }
  if (inQuotes) throw new Error("unterminated quote");
  if (field !== "" || row.length > 0) endRow();
  return rows;
}

/** Cells only (see parseCsvRows). */
export function parseCsv(text: string): string[][] {
  return parseCsvRows(text).map((r) => r.cells);
}

// ------------------------------------------------------------------------------------------
// Spreadsheet formula cells (CSV injection)
// ------------------------------------------------------------------------------------------

/** Cells a spreadsheet would run as a formula: starting with =, +, -, @, tab or carriage return. */
const FORMULA_START = /^[=+\-@\t\r]/;

export function looksLikeFormula(value: string): boolean {
  return FORMULA_START.test(value);
}

/**
 * Stores a formula-like cell as text by prefixing a single quote (OWASP CSV injection advice),
 * so it stays inert if the list is opened in a spreadsheet later. Mirrors networking._csv_safe_text.
 */
export function csvSafeText(value: string): string {
  return looksLikeFormula(value) ? `'${value}` : value;
}

// ------------------------------------------------------------------------------------------
// Header mapping
// ------------------------------------------------------------------------------------------

export type ImportColumn = "name" | "email" | "company" | "group";

const HEADER_ALIASES: Record<ImportColumn, readonly string[]> = {
  name: ["name", "full name", "fullname", "attendee name"],
  email: ["email", "e-mail", "email address", "e-mail address"],
  company: ["company", "organization", "organisation", "company name"],
  group: ["group", "attendee group", "attendee_group", "group name"],
};

const normalizeHeader = (value: string) => value.trim().toLowerCase().replace(/[_\s]+/g, " ");

/** Column index per known header, or an error message when name or email is missing. */
export function mapHeader(header: readonly string[]): { ok: true; columns: Partial<Record<ImportColumn, number>> } | { ok: false; error: string } {
  const columns: Partial<Record<ImportColumn, number>> = {};
  header.forEach((cell, index) => {
    const key = normalizeHeader(cell);
    for (const column of Object.keys(HEADER_ALIASES) as ImportColumn[]) {
      if (columns[column] === undefined && HEADER_ALIASES[column].some((alias) => normalizeHeader(alias) === key)) {
        columns[column] = index;
      }
    }
  });
  const missing = (["name", "email"] as const).filter((c) => columns[c] === undefined);
  if (missing.length > 0) {
    return {
      ok: false,
      error: `The first row must be a header with the columns name, email, company and group (missing: ${missing.join(", ")}).`,
    };
  }
  return { ok: true, columns };
}

// ------------------------------------------------------------------------------------------
// Validation report
// ------------------------------------------------------------------------------------------

/** Same shape the database accepts (attendees_email_format) plus zod's stricter check. */
const DB_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const emailSchema = z.email();

export function isValidInviteEmail(value: string): boolean {
  return value.length <= 254 && DB_EMAIL.test(value) && emailSchema.safeParse(value).success;
}

const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;
const charLength = (value: string) => [...value].length;

/**
 * One CSV row, validated on the server. Email problems map to "invalid_email", the rest to
 * "invalid"; the group is resolved against the event's groups afterwards.
 */
export const inviteRowSchema = z.object({
  name: z
    .string()
    .trim()
    .refine((v) => v !== "", "name is missing")
    .refine((v) => charLength(v) <= IMPORT_LIMITS.name, `name must be at most ${IMPORT_LIMITS.name} characters`)
    .refine((v) => !CONTROL_CHARS.test(v), "name has characters that are not allowed"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => v !== "", "email is missing")
    .refine((v) => v === "" || !looksLikeFormula(v), "email cannot start with =, +, - or @")
    .refine((v) => v === "" || looksLikeFormula(v) || isValidInviteEmail(v), "email is not valid"),
  company: z
    .string()
    .trim()
    .refine((v) => charLength(v) <= IMPORT_LIMITS.company, `company must be at most ${IMPORT_LIMITS.company} characters`)
    .refine((v) => !CONTROL_CHARS.test(v), "company has characters that are not allowed"),
  group: z.string().trim().max(100, "group name is too long"),
});

export type ImportRowStatus = "add" | "duplicate" | "invalid_email" | "unknown_group" | "invalid";

export type ImportRowResult = {
  /** Line number in the file (the header is line 1). */
  line: number;
  name: string;
  email: string;
  company: string;
  group: string;
  status: ImportRowStatus;
  /** What is wrong, in plain words, written to follow "Row 4: " (lower case, no full stop). */
  message?: string;
};

/**
 * One plain sentence for a row that will not be added: "Row 4: email is missing". Row numbers are
 * file lines, so they match the row numbers in a spreadsheet (the header is row 1).
 */
export function describeImportRow(row: Pick<ImportRowResult, "line" | "message">): string {
  return `Row ${row.line}: ${row.message ?? "this row cannot be added"}`;
}

export type InviteToAdd = { name: string; email: string; company: string | null; groupId: string | null };

export type ImportReport = {
  rows: ImportRowResult[];
  toAdd: InviteToAdd[];
  counts: Record<ImportRowStatus, number> & { total: number };
};

export type ImportContext = {
  /** The event's attendee groups (matched by name, case-insensitive). */
  groups: readonly { id: string; name: string }[];
  /** Emails already in the event (any status), any case. */
  existingEmails: Iterable<string>;
};

export type ImportParseResult = { ok: true; report: ImportReport } | { ok: false; error: string };

/**
 * Builds the validation report for a CSV file: which rows will be added, and which are duplicates
 * (in the file or already in the event), have an invalid email, an unknown group or another problem.
 */
export function buildImportReport(csvText: string, context: ImportContext): ImportParseResult {
  if (new TextEncoder().encode(csvText).length > IMPORT_LIMITS.maxBytes) {
    return { ok: false, error: "The file is larger than 1 MB. Split it into smaller files." };
  }
  let table: CsvRow[];
  try {
    table = parseCsvRows(csvText);
  } catch {
    return { ok: false, error: "The file is not a valid CSV (a quoted value is not closed)." };
  }
  if (table.length === 0) return { ok: false, error: "The file is empty." };

  const header = mapHeader(table[0].cells);
  if (!header.ok) return { ok: false, error: header.error };
  const body = table.slice(1);
  if (body.length === 0) return { ok: false, error: "The file has a header but no attendee rows." };
  if (body.length > IMPORT_LIMITS.maxRows) {
    return { ok: false, error: `The file has ${body.length} rows; import at most ${IMPORT_LIMITS.maxRows} at a time.` };
  }

  const groupsByName = new Map(context.groups.map((g) => [g.name.trim().toLowerCase(), g.id]));
  const existing = new Set([...context.existingEmails].map((e) => e.trim().toLowerCase()));
  const seen = new Set<string>();
  const cell = (cells: string[], column: ImportColumn) => {
    const index = header.columns[column];
    return index === undefined ? "" : (cells[index] ?? "").trim();
  };

  const rows: ImportRowResult[] = [];
  const toAdd: InviteToAdd[] = [];
  for (const { line, cells } of body) {
    const raw = { name: cell(cells, "name"), email: cell(cells, "email"), company: cell(cells, "company"), group: cell(cells, "group") };
    const base = { line, ...raw, email: raw.email.toLowerCase() };
    const reject = (status: Exclude<ImportRowStatus, "add">, message: string) => {
      rows.push({ ...base, status, message });
    };

    const parsed = inviteRowSchema.safeParse(raw);
    if (!parsed.success) {
      // Report the first problem; name/company problems before email problems.
      const issues = parsed.error.issues;
      const other = issues.find((i) => i.path[0] !== "email");
      const email = issues.find((i) => i.path[0] === "email");
      if (other) reject("invalid", other.message);
      else reject("invalid_email", email?.message ?? "email is not valid");
      continue;
    }
    const { name, email, company, group } = parsed.data;
    const groupId = group === "" ? null : (groupsByName.get(group.toLowerCase()) ?? undefined);
    if (groupId === undefined) {
      reject("unknown_group", `no attendee group called "${group}" in this event`);
      continue;
    }
    if (existing.has(email)) {
      reject("duplicate", "this email is already on the event's list");
      continue;
    }
    if (seen.has(email)) {
      reject("duplicate", "this email repeats an earlier row in the file");
      continue;
    }

    seen.add(email);
    rows.push({ ...base, status: "add" });
    toAdd.push({ name: csvSafeText(name), email, company: company === "" ? null : csvSafeText(company), groupId });
  }

  const counts = { total: rows.length, add: 0, duplicate: 0, invalid_email: 0, unknown_group: 0, invalid: 0 };
  for (const row of rows) counts[row.status]++;
  return { ok: true, report: { rows, toAdd, counts } };
}

// ------------------------------------------------------------------------------------------
// Invite list
// ------------------------------------------------------------------------------------------

export type InviteListItem = {
  id: string;
  name: string;
  email: string;
  company: string | null;
  groupName: string | null;
  status: AttendeeStatus;
  /** When the attendee joined (ISO timestamp), shown in the event time zone. Null while invited. */
  joinedAt?: string | null;
};

export const INVITE_STATUS_FILTERS = ["all", "invited", "joined"] as const;
export type InviteStatusFilter = (typeof INVITE_STATUS_FILTERS)[number];

export function parseInviteStatusFilter(value: unknown): InviteStatusFilter {
  return typeof value === "string" && (INVITE_STATUS_FILTERS as readonly string[]).includes(value)
    ? (value as InviteStatusFilter)
    : "all";
}

/** Normalized search text from a query string value (trimmed, at most 100 characters). */
export function parseInviteQuery(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, 100) : "";
}

/** Counts per status for the filter tabs ("all" excludes removed attendees). */
export function countInvites(items: readonly InviteListItem[]): Record<InviteStatusFilter, number> {
  const invited = items.filter((i) => i.status === "invited").length;
  const joined = items.filter((i) => i.status === "joined").length;
  return { all: invited + joined, invited, joined };
}

/** Case-insensitive search on name, email and company, plus a status filter. Keeps the input order. */
export function filterInvites(items: readonly InviteListItem[], query: string, status: InviteStatusFilter): InviteListItem[] {
  const q = query.trim().toLowerCase();
  return items.filter((item) => {
    if (item.status === "removed") return false;
    if (status !== "all" && item.status !== status) return false;
    if (q === "") return true;
    return [item.name, item.email, item.company ?? ""].some((value) => value.toLowerCase().includes(q));
  });
}
