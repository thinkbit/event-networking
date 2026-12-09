/**
 * CSV exports of attendees, meetings and feedback (NET-08-2). Pure functions, no I/O.
 *
 * The rows come from the RPCs networking.export_attendees / export_meetings / export_feedback
 * (owner/admin only, one audit_log row per call, no messages, no contact notes, no badge codes).
 * Every timestamp is written in the event's time zone, which is also in each header and in a
 * "Time zone" column, so a file stays readable on its own.
 */
import { toCsv, type CsvValue } from "./csv";
import { formatLocalTime, localDay } from "./slots";

export const EXPORT_KINDS = ["attendees", "meetings", "feedback"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

export const EXPORT_LABELS: Record<ExportKind, string> = {
  attendees: "Attendees",
  meetings: "Meetings",
  feedback: "Feedback",
};

export function isExportKind(value: unknown): value is ExportKind {
  return typeof value === "string" && (EXPORT_KINDS as readonly string[]).includes(value);
}

export type AttendeeExportRow = {
  name: string;
  email: string;
  company: string | null;
  job_title: string | null;
  group_name: string | null;
  status: string;
  visibility: string;
  joined_at: string | null;
  time_zone: string;
};

export type MeetingExportRow = {
  meeting_id: string;
  day: string;
  starts_at: string;
  ends_at: string;
  time_zone: string;
  location_name: string;
  status: string;
  source: string;
  attendee_a_name: string;
  attendee_a_email: string;
  attendee_a_company: string | null;
  attendee_a_group: string | null;
  attendee_b_name: string;
  attendee_b_email: string;
  attendee_b_company: string | null;
  attendee_b_group: string | null;
  booked_at: string;
};

export type FeedbackExportRow = {
  meeting_id: string;
  day: string;
  starts_at: string;
  time_zone: string;
  location_name: string;
  meeting_status: string;
  attendee_name: string;
  attendee_email: string;
  other_attendee_name: string;
  useful: boolean | null;
  happened: boolean | null;
  note: string | null;
  submitted_at: string;
};

/** "2026-12-10 09:00" in `timeZone`; empty for a missing or invalid instant. */
export function formatLocalDateTime(instant: string | null | undefined, timeZone: string): string {
  if (!instant) return "";
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return "";
  return `${localDay(date, timeZone)} ${formatLocalTime(date, timeZone)}`;
}

const yesNo = (value: boolean | null): string => (value === null ? "" : value ? "yes" : "no");

export function attendeesCsv(rows: readonly AttendeeExportRow[], timeZone: string): string {
  const headers = [
    "Name", "Email", "Company", "Job title", "Group", "Status", "Visibility", `Joined at (${timeZone})`, "Time zone",
  ];
  return toCsv(
    headers,
    rows.map((r): CsvValue[] => [
      r.name, r.email, r.company, r.job_title, r.group_name, r.status, r.visibility,
      formatLocalDateTime(r.joined_at, timeZone), timeZone,
    ]),
  );
}

export function meetingsCsv(rows: readonly MeetingExportRow[], timeZone: string): string {
  const headers = [
    "Meeting ID", "Day", `Start (${timeZone})`, `End (${timeZone})`, "Time zone", "Location", "Status", "Booked via",
    "Attendee A name", "Attendee A email", "Attendee A company", "Attendee A group",
    "Attendee B name", "Attendee B email", "Attendee B company", "Attendee B group",
    `Booked at (${timeZone})`,
  ];
  return toCsv(
    headers,
    rows.map((r): CsvValue[] => [
      r.meeting_id, r.day, formatLocalDateTime(r.starts_at, timeZone), formatLocalDateTime(r.ends_at, timeZone), timeZone,
      r.location_name, r.status, r.source,
      r.attendee_a_name, r.attendee_a_email, r.attendee_a_company, r.attendee_a_group,
      r.attendee_b_name, r.attendee_b_email, r.attendee_b_company, r.attendee_b_group,
      formatLocalDateTime(r.booked_at, timeZone),
    ]),
  );
}

export function feedbackCsv(rows: readonly FeedbackExportRow[], timeZone: string): string {
  const headers = [
    "Meeting ID", "Day", `Start (${timeZone})`, "Time zone", "Location", "Meeting status",
    "Attendee", "Attendee email", "Other attendee", "Useful", "Happened", "Note", `Submitted at (${timeZone})`,
  ];
  return toCsv(
    headers,
    rows.map((r): CsvValue[] => [
      r.meeting_id, r.day, formatLocalDateTime(r.starts_at, timeZone), timeZone, r.location_name, r.meeting_status,
      r.attendee_name, r.attendee_email, r.other_attendee_name, yesNo(r.useful), yesNo(r.happened), r.note,
      formatLocalDateTime(r.submitted_at, timeZone),
    ]),
  );
}

/** "sample-business-expo-2026-attendees-2026-12-09.csv": safe ASCII, no path characters. */
export function exportFilename(kind: ExportKind, eventName: string, day: string): string {
  const slug =
    eventName
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "event";
  const safeDay = /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : "export";
  return `${slug}-${kind}-${safeDay}.csv`;
}
