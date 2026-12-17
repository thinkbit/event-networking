/**
 * Blocking and reporting (NET-02-5): the report reasons, the organizer review statuses and the
 * server-side validation (zod) for the block, report and review actions. Pure, no I/O.
 * The database enforces the same limits (attendee_reports checks, review_attendee_report()).
 */
import { z } from "zod";

import { charLength, normalizeNewlines } from "./profile-input";

/** Same values as the CHECK constraint on networking.attendee_reports.reason. */
export const REPORT_REASONS = ["spam", "inappropriate", "harassment", "fake_profile", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_REASON_LABELS: Record<ReportReason, { label: string; description: string }> = {
  spam: { label: "Spam", description: "Unwanted sales messages or repeated promotion." },
  inappropriate: { label: "Inappropriate", description: "Content that is offensive or not suitable for the event." },
  harassment: { label: "Harassment", description: "Behavior that is threatening, abusive or makes you uncomfortable." },
  fake_profile: { label: "Fake profile", description: "Pretends to be someone else or looks made up." },
  other: { label: "Other", description: "Something else the organizers should know about." },
};

export const REPORT_STATUSES = ["open", "dismissed", "actioned"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  open: "Open",
  dismissed: "Dismissed",
  actioned: "Actioned",
};

/** The database allows 2000; the form stays well below it. */
export const REPORT_NOTE_MAX = 500;
export const ORGANIZER_NOTE_MAX = 1000;

export function isReportReason(value: unknown): value is ReportReason {
  return typeof value === "string" && (REPORT_REASONS as readonly string[]).includes(value);
}

export function isReportStatus(value: unknown): value is ReportStatus {
  return typeof value === "string" && (REPORT_STATUSES as readonly string[]).includes(value);
}

const id = z.guid({ message: "Invalid id." });

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/** Optional free text: trimmed, LF newlines, empty becomes null. */
function optionalNote(label: string, max: number) {
  return z
    .string()
    .optional()
    .nullable()
    .transform((value) => normalizeNewlines(value ?? "").trim())
    .refine((value) => !CONTROL_CHARS.test(value), `${label} contains characters that are not allowed.`)
    .refine((value) => charLength(value) <= max, `${label} must be at most ${max} characters.`)
    .transform((value) => (value === "" ? null : value));
}

export const blockInput = z.object({ eventId: id, attendeeId: id });

export const reportInput = z.object({
  eventId: id,
  attendeeId: id,
  reason: z.enum(REPORT_REASONS, { message: "Choose a reason." }),
  note: optionalNote("The note", REPORT_NOTE_MAX),
});

export const reviewInput = z
  .object({
    reportId: id,
    status: z.enum(["dismissed", "actioned"], { message: "Choose Dismiss or Mark actioned." }),
    note: optionalNote("The note", ORGANIZER_NOTE_MAX),
    removeAttendee: z.boolean(),
  })
  .refine((value) => !value.removeAttendee || value.status === "actioned", {
    path: ["removeAttendee"],
    message: "Someone can only be removed when the report is marked actioned.",
  });

export type ReportInput = z.infer<typeof reportInput>;
export type ReviewInput = z.infer<typeof reviewInput>;

/** Filter value from `?status=`: anything unknown means "open" (the queue's default). */
export function parseStatusFilter(value: string | null | undefined): ReportStatus | "all" {
  if (value === "all") return "all";
  return isReportStatus(value) ? value : "open";
}
