/**
 * Server-side validation for the attendee profile (NET-02): text fields, links, join code and the
 * profile photo. Pure functions plus zod schemas, no I/O. The database has looser limits (bio up to
 * 1000 characters, name up to 200); these are the product limits and run in the server actions.
 */
import { z } from "zod";

export const PROFILE_LIMITS = {
  name: 100,
  jobTitle: 100,
  company: 100,
  bio: 500,
  maxLinks: 10,
  linkLabel: 40,
  linkUrl: 500,
} as const;

/** Photo rules; the Storage bucket enforces the same size and types (profile_photos_storage migration). */
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const PHOTO_BUCKET = "profile-photos";
export const PHOTO_TYPES = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
} as const;
export type PhotoContentType = keyof typeof PHOTO_TYPES;

/** Number of characters as the database counts them (code points, not UTF-16 units). */
export function charLength(value: string): number {
  return [...value].length;
}

/** Browsers submit textarea line breaks as CRLF; store and count them as LF. */
export function normalizeNewlines(value: string): string {
  return value.replace(/\r\n?/g, "\n");
}

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function cleanText(label: string, max: number, multiline: boolean) {
  return z
    .string()
    .transform((value) => (multiline ? normalizeNewlines(value) : value).trim())
    .refine((value) => !CONTROL_CHARS.test(value), `${label} contains characters that are not allowed.`)
    .refine((value) => multiline || !/[\n\r]/.test(value), `${label} must be a single line.`)
    .refine((value) => charLength(value) <= max, `${label} must be at most ${max} characters.`);
}

const requiredText = (label: string, max: number) =>
  cleanText(label, max, false).refine((value) => value.length > 0, `${label} is required.`);

/** Optional text: trimmed, and an empty value is stored as null. */
const optionalText = (label: string, max: number, multiline = false) =>
  cleanText(label, max, multiline).transform((value): string | null => (value === "" ? null : value));

/**
 * Accepts "example.ph/me" (https:// is added) and full http(s) URLs. Rejects other schemes
 * (javascript:, data:, mailto: ...), credentials in the URL, markup characters (< > " ' ` and
 * backslash) and hosts without a dot.
 * Returns the normalized URL string, or null when invalid.
 */
export function normalizeLinkUrl(input: string): string | null {
  const raw = input.trim();
  if (raw === "" || charLength(raw) > PROFILE_LIMITS.linkUrl || /\s/.test(raw)) return null;
  // Markup characters never belong in a URL we store; they would only be there to smuggle HTML.
  if (/[<>"'`\\]/.test(raw)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[^/?#]*:\d+(?:[/?#]|$)/.test(raw);
  const candidate = hasScheme ? raw : `https://${raw.replace(/^\/\//, "")}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (!url.hostname.includes(".") || url.hostname.startsWith(".") || url.hostname.endsWith(".")) return null;
  return candidate;
}

/** True for a URL that is safe to render as a link (http or https only). Use when displaying stored links. */
export function isSafeLinkUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export type ProfileLink = { label: string; url: string };

const linkSchema = z
  .object({ label: z.string(), url: z.string() })
  .transform((link, ctx): ProfileLink => {
    const url = normalizeLinkUrl(link.url);
    if (!url) {
      ctx.addIssue({ code: "custom", path: ["url"], message: `"${link.url.trim().slice(0, 60)}" is not a valid web address (use http or https).` });
      return z.NEVER;
    }
    const label = link.label.trim();
    if (charLength(label) > PROFILE_LIMITS.linkLabel) {
      ctx.addIssue({ code: "custom", path: ["label"], message: `A link label must be at most ${PROFILE_LIMITS.linkLabel} characters.` });
      return z.NEVER;
    }
    if (CONTROL_CHARS.test(label) || /[\n\r]/.test(label)) {
      ctx.addIssue({ code: "custom", path: ["label"], message: "A link label contains characters that are not allowed." });
      return z.NEVER;
    }
    return { label: label || new URL(url).hostname.replace(/^www\./, ""), url };
  });

export const profileSchema = z.object({
  name: requiredText("Display name", PROFILE_LIMITS.name),
  jobTitle: optionalText("Job title", PROFILE_LIMITS.jobTitle),
  company: optionalText("Company", PROFILE_LIMITS.company),
  bio: optionalText("Short bio", PROFILE_LIMITS.bio, true),
  links: z.array(linkSchema).max(PROFILE_LIMITS.maxLinks, `Add at most ${PROFILE_LIMITS.maxLinks} links.`),
});

export type ProfileInput = z.output<typeof profileSchema>;

export type RawProfileInput = {
  name?: string | null;
  jobTitle?: string | null;
  company?: string | null;
  bio?: string | null;
  /** Parallel arrays from the form; a row with both label and URL empty is ignored. */
  linkLabels?: readonly string[];
  linkUrls?: readonly string[];
};

export type ProfileFieldErrors = Partial<Record<"name" | "jobTitle" | "company" | "bio" | "links", string>>;

export type ProfileParseResult =
  | { ok: true; data: ProfileInput }
  | { ok: false; errors: ProfileFieldErrors };

/** Validates and normalizes the profile form. The first message per field is returned. */
export function parseProfileInput(raw: RawProfileInput): ProfileParseResult {
  const labels = raw.linkLabels ?? [];
  const urls = raw.linkUrls ?? [];
  const links: { label: string; url: string }[] = [];
  for (let i = 0; i < Math.max(labels.length, urls.length); i++) {
    const label = labels[i] ?? "";
    const url = urls[i] ?? "";
    if (label.trim() === "" && url.trim() === "") continue;
    links.push({ label, url });
  }

  const parsed = profileSchema.safeParse({
    name: raw.name ?? "",
    jobTitle: raw.jobTitle ?? "",
    company: raw.company ?? "",
    bio: raw.bio ?? "",
    links,
  });
  if (parsed.success) return { ok: true, data: parsed.data };

  const errors: ProfileFieldErrors = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && field in profileSchema.shape && !(field in errors)) {
      errors[field as keyof ProfileFieldErrors] = issue.message;
    }
  }
  return { ok: false, errors };
}

/** Reads stored `attendees.links` (jsonb) defensively: drops anything that is not a safe {label, url}. */
export function readStoredLinks(value: unknown): ProfileLink[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): ProfileLink[] => {
    if (typeof item !== "object" || item === null) return [];
    const { label, url } = item as Record<string, unknown>;
    if (!isSafeLinkUrl(url)) return [];
    return [{ label: typeof label === "string" && label.trim() ? label : url, url }];
  });
}

// ------------------------------------------------------------------------------------------
// Join code
// ------------------------------------------------------------------------------------------

/** Join codes are 6-12 uppercase letters/digits (events_join_code_format); input is case-insensitive. */
export const joinCodeSchema = z
  .string()
  .transform((value) => value.replace(/[\s-]+/g, "").toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9]{6,12}$/, "Enter the join code from your invite (6 to 12 letters and numbers)."));

// ------------------------------------------------------------------------------------------
// Photo
// ------------------------------------------------------------------------------------------

/** Detects the real image type from the first bytes (the browser-sent type is not trusted). */
export function sniffImageType(bytes: Uint8Array): PhotoContentType | null {
  const startsWith = (signature: readonly number[], offset = 0) =>
    bytes.length >= offset + signature.length && signature.every((byte, i) => bytes[offset + i] === byte);

  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith([0xff, 0xd8, 0xff])) return "image/jpeg";
  // "RIFF" <size> "WEBP"
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

export type PhotoCheck =
  | { ok: true; contentType: PhotoContentType; extension: (typeof PHOTO_TYPES)[PhotoContentType] }
  | { ok: false; error: string };

/**
 * Validates an uploaded photo: PNG, JPG or WebP, at most 2 MB, not empty, and the content must
 * match the declared type. `head` only needs the first 12 bytes.
 */
export function checkPhoto(file: { type: string; size: number }, head: Uint8Array): PhotoCheck {
  if (file.size <= 0) return { ok: false, error: "Choose a photo to upload." };
  if (file.size > PHOTO_MAX_BYTES) return { ok: false, error: "The photo is larger than 2 MB. Choose a smaller one." };
  const kind = sniffImageType(head);
  const declared = file.type.toLowerCase();
  if (!kind || !(declared in PHOTO_TYPES) || declared !== kind) {
    return { ok: false, error: "Use a PNG, JPG or WebP image." };
  }
  return { ok: true, contentType: kind, extension: PHOTO_TYPES[kind] };
}

/** "1.4 MB", "820 KB": a file size for messages. */
export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Quick check of a file the person just picked, before it is uploaded (type and size as the browser
 * reports them). It only saves a round trip: the server still checks the real content in checkPhoto.
 * Returns an error message, or null when the file may be uploaded.
 */
export function checkPhotoSelection(file: { type: string; size: number }): string | null {
  if (file.size <= 0) return "This file is empty. Choose another photo.";
  if (!(file.type.toLowerCase() in PHOTO_TYPES)) return "Use a PNG, JPG or WebP image.";
  if (file.size > PHOTO_MAX_BYTES) {
    return `The photo is larger than 2 MB (yours is ${formatFileSize(file.size)}). Choose a smaller one.`;
  }
  return null;
}

/** Storage path `<event_id>/<attendee_id>/<id>.<ext>` (the bucket policies read the first two folders). */
export function buildPhotoPath(eventId: string, attendeeId: string, fileId: string, extension: string): string {
  return `${eventId}/${attendeeId}/${fileId}.${extension}`;
}

/** True when `path` lives inside this attendee's own folder of this event. */
export function isOwnPhotoPath(path: string | null | undefined, eventId: string, attendeeId: string): boolean {
  if (!path) return false;
  const prefix = `${eventId}/${attendeeId}/`;
  const file = path.slice(prefix.length);
  return path.startsWith(prefix) && /^[A-Za-z0-9._-]{1,120}$/.test(file) && !file.includes("..");
}
