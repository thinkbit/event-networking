/**
 * Contacts and the badge (NET-07-2). Pure functions, no I/O.
 *
 * Who may be saved is decided by the database: networking.save_contact_by_badge() works for any
 * joined attendee of the event whose badge code you have (scanning in person overrides directory
 * visibility) but never across a block; contacts are private to the person who saved them (RLS), so
 * the note is too. This file holds the input rules, the badge link and the shaping of rows.
 */
import { z } from "zod";

import { errorMessage } from "./errors";
import { charLength, normalizeNewlines, readStoredLinks, type ProfileLink } from "./profile-input";

/** Same limit as the CHECK constraint networking.contacts.contacts_note_length. */
export const CONTACT_NOTE_MAX_LENGTH = 2000;

/** Badge codes are 32 lowercase hex characters (networking.new_badge_code()). */
const BADGE_CODE = /^[0-9a-f]{32}$/;

/** Never even normalize something absurd (a pasted file); far above the real limits. */
const RAW_INPUT_LIMIT = 20_000;

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

const BAD_CODE = "That does not look like a badge code. Paste the 32-character code or the link from the badge page.";

/**
 * The badge code in what the user typed, pasted or scanned: the bare code, or the link on a badge QR
 * (`https://host/contacts/add?code=<code>`). Null when there is no valid code in it.
 */
export function extractBadgeCode(input: string): string | null {
  const raw = input.trim();
  if (raw === "" || raw.length > 2000) return null;
  // Typed as shown on the badge page ("0123 4567 …", NET-07-4) or with dashes: spaces and dashes go.
  const bare = raw.toLowerCase().replace(/[\s-]+/g, "");
  if (BADGE_CODE.test(bare)) return bare;
  try {
    const code = new URL(raw).searchParams.get("code")?.trim().toLowerCase();
    return code && BADGE_CODE.test(code) ? code : null;
  } catch {
    return null;
  }
}

/**
 * The badge code as printed under the QR (NET-07-4): groups of four, "0123 4567 89ab …", easier to
 * read out and type. extractBadgeCode() accepts it with or without the spaces.
 */
export function formatBadgeCode(code: string): string {
  return code.match(/.{1,4}/g)?.join(" ") ?? code;
}

/** The address the badge QR encodes. Opening it never saves anything by itself: it asks first. */
export function badgeLink(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, "")}/contacts/add?code=${encodeURIComponent(code)}`;
}

export const saveContactInput = z.object({
  code: z
    .string({ error: BAD_CODE })
    .max(RAW_INPUT_LIMIT, { error: BAD_CODE })
    .transform((value, ctx) => {
      const code = extractBadgeCode(value);
      if (!code) ctx.addIssue({ code: "custom", message: BAD_CODE });
      return code ?? "";
    }),
});

/** A private note: line breaks as LF, control characters removed, trimmed; empty means "no note" (null). */
export function normalizeNote(raw: string): string | null {
  const note = normalizeNewlines(raw).replace(CONTROL_CHARS, "").trim();
  return note === "" ? null : note;
}

export const noteSchema = z
  .string({ error: "Write the note as text." })
  .max(RAW_INPUT_LIMIT, { error: `Notes can be up to ${CONTACT_NOTE_MAX_LENGTH.toLocaleString("en-PH")} characters.` })
  .transform(normalizeNote)
  .refine((note) => note === null || charLength(note) <= CONTACT_NOTE_MAX_LENGTH, {
    error: `Notes can be up to ${CONTACT_NOTE_MAX_LENGTH.toLocaleString("en-PH")} characters.`,
  });

export const updateNoteInput = z.object({
  contactId: z.uuid(),
  note: noteSchema,
});

/** User-facing text for a failed save. Never passes database text through. */
export function saveContactErrorMessage(error: { code?: string | null } | null | undefined): string {
  if (error?.code === "NW005") return "We could not find that badge. Check the code, or scan the QR again.";
  // NW003 is also the answer for a block, so the text must not say which case it is.
  if (error?.code === "NW003") return "You cannot save this badge as a contact. Check that it is not your own badge.";
  return errorMessage(error);
}

export const CONTACT_SOURCE_LABELS = { qr: "Scanned badge", meeting: "Met in a meeting" } as const;

export type Contact = {
  contactId: string;
  attendeeId: string;
  name: string;
  company: string | null;
  jobTitle: string | null;
  photoPath: string | null;
  links: ProfileLink[];
  note: string | null;
  source: keyof typeof CONTACT_SOURCE_LABELS;
  savedAt: string;
};

export type ContactRow = {
  contact_id: string;
  attendee_id: string;
  name: string;
  company: string | null;
  job_title: string | null;
  photo_path: string | null;
  links: unknown;
  note: string | null;
  source: string;
  saved_at: string;
};

export function toContact(row: ContactRow): Contact {
  return {
    contactId: row.contact_id,
    attendeeId: row.attendee_id,
    name: row.name,
    company: row.company,
    jobTitle: row.job_title,
    photoPath: row.photo_path,
    links: readStoredLinks(row.links),
    note: row.note,
    source: row.source === "meeting" ? "meeting" : "qr",
    savedAt: row.saved_at,
  };
}
