/**
 * Events (NET-01): input validation, status lifecycle and organizer-role rules. Pure, no I/O.
 * The database enforces the same rules again (events_dates_order, events_name_length, the time zone
 * check in events_before_write, events_status_transition, org_roles policies and org_roles_keep_owner).
 */
import { z } from "zod";

import { DEFAULT_TIME_ZONE } from "@/config/app";
import type { EventStatus, OrgRole } from "@/lib/supabase/types";

// ------------------------------------------------------------------------------------------
// Status lifecycle: draft -> open -> closed
// ------------------------------------------------------------------------------------------

export const EVENT_STATUSES = ["draft", "open", "closed"] as const satisfies readonly EventStatus[];

export const EVENT_STATUS_LABEL: Record<EventStatus, string> = {
  draft: "Draft",
  open: "Open",
  closed: "Closed",
};

const NEXT_STATUS: Record<EventStatus, EventStatus | null> = {
  draft: "open",
  open: "closed",
  closed: null,
};

export function isEventStatus(value: unknown): value is EventStatus {
  return typeof value === "string" && (EVENT_STATUSES as readonly string[]).includes(value);
}

/** The status an event can move to next, or null when it is closed. */
export function nextEventStatus(from: EventStatus): EventStatus | null {
  return NEXT_STATUS[from];
}

/** True only for draft -> open and open -> closed (mirror of networking.events_status_transition). */
export function canTransitionEventStatus(from: EventStatus, to: EventStatus): boolean {
  return NEXT_STATUS[from] === to;
}

/** Button label for moving an event to `to`. */
export function statusActionLabel(to: EventStatus): string {
  return to === "open" ? "Open event" : to === "closed" ? "Close event" : "Move to draft";
}

// ------------------------------------------------------------------------------------------
// Organizer roles
// ------------------------------------------------------------------------------------------

export const ORG_ROLES = ["owner", "admin", "staff"] as const satisfies readonly OrgRole[];

export const ORG_ROLE_LABEL: Record<OrgRole, string> = {
  owner: "Owner",
  admin: "Admin",
  staff: "Staff",
};

export const ORG_ROLE_DESCRIPTION: Record<OrgRole, string> = {
  owner: "Everything, including adding and removing owners.",
  admin: "Creates and edits events, changes their status, manages admins and staff.",
  staff: "Views events and runs the event day. Cannot create, edit or change the status of events.",
};

export function isOrgRole(value: unknown): value is OrgRole {
  return typeof value === "string" && (ORG_ROLES as readonly string[]).includes(value);
}

/** Owners and admins create, edit and change the status of events; staff only view them. */
export function canEditEvents(role: OrgRole | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

/** Owners and admins manage organizers. */
export function canManageOrganizers(role: OrgRole | null | undefined): boolean {
  return canEditEvents(role);
}

/**
 * True when `actor` may grant `role`, or change / remove someone who holds `role`.
 * Owner roles are owner-only (mirror of the org_roles policies).
 */
export function canAssignOrgRole(actor: OrgRole | null | undefined, role: OrgRole): boolean {
  if (!canManageOrganizers(actor)) return false;
  return role !== "owner" || actor === "owner";
}

/** Roles `actor` may hand out, in display order. */
export function assignableOrgRoles(actor: OrgRole | null | undefined): OrgRole[] {
  return ORG_ROLES.filter((role) => canAssignOrgRole(actor, role));
}

export const LAST_OWNER_MESSAGE =
  "An organization needs at least one owner. Make someone else an owner first, then try again.";

/**
 * Checks removing (`newRole` null) or changing the role of an organizer whose current role is
 * `currentRole`, given how many owners the org has. Returns an error message or null.
 */
export function lastOwnerError(currentRole: OrgRole, newRole: OrgRole | null, ownerCount: number): string | null {
  if (currentRole !== "owner" || newRole === "owner") return null;
  return ownerCount <= 1 ? LAST_OWNER_MESSAGE : null;
}

// ------------------------------------------------------------------------------------------
// Time zones
// ------------------------------------------------------------------------------------------

/** True for an IANA time zone name the runtime knows ("Asia/Manila", "UTC"). Offsets like "+08:00" are rejected. */
export function isValidTimeZone(value: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Time zones for the picker: Asia/Manila first, then every zone the runtime supports. */
export function timeZoneOptions(): string[] {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return [DEFAULT_TIME_ZONE, ...all.filter((tz) => tz !== DEFAULT_TIME_ZONE)];
}

// ------------------------------------------------------------------------------------------
// Event input
// ------------------------------------------------------------------------------------------

export const EVENT_LIMITS = {
  name: 120,
  venue: 200,
  description: 5000,
} as const;

/** True for a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Start/end order check on YYYY-MM-DD strings (they sort as text). Returns an error or null. */
export function eventDatesError(startsOn: string, endsOn: string): string | null {
  if (!isIsoDate(startsOn) || !isIsoDate(endsOn)) return null;
  return endsOn < startsOn ? "The end date cannot be before the start date." : null;
}

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const charLength = (value: string) => [...value].length;

function text(label: string, max: number, multiline = false) {
  return z
    .string()
    .transform((value) => (multiline ? value.replace(/\r\n?/g, "\n") : value).trim())
    .refine((value) => !CONTROL_CHARS.test(value), `${label} contains characters that are not allowed.`)
    .refine((value) => multiline || !/[\n\r]/.test(value), `${label} must be a single line.`)
    .refine((value) => charLength(value) <= max, `${label} must be at most ${max} characters.`);
}

const optional = (label: string, max: number, multiline = false) =>
  text(label, max, multiline).transform((value): string | null => (value === "" ? null : value));

const date = (label: string) =>
  z
    .string()
    .trim()
    .refine((value) => value !== "", `${label} is required.`)
    .refine((value) => value === "" || isIsoDate(value), `${label} must be a valid date.`);

export const eventInputSchema = z
  .object({
    name: text("Event name", EVENT_LIMITS.name).refine((value) => value.length > 0, "Event name is required."),
    startsOn: date("Start date"),
    endsOn: date("End date"),
    timeZone: z
      .string()
      .trim()
      .transform((value) => value || DEFAULT_TIME_ZONE)
      .refine(isValidTimeZone, "Choose a valid time zone, for example Asia/Manila."),
    venue: optional("Venue", EVENT_LIMITS.venue),
    description: optional("Description", EVENT_LIMITS.description, true),
  })
  .superRefine((value, ctx) => {
    const error = eventDatesError(value.startsOn, value.endsOn);
    if (error) ctx.addIssue({ code: "custom", path: ["endsOn"], message: error });
  });

export type EventInput = z.output<typeof eventInputSchema>;
export type EventField = "name" | "startsOn" | "endsOn" | "timeZone" | "venue" | "description";
export type EventFieldErrors = Partial<Record<EventField, string>>;

export type RawEventInput = Partial<Record<EventField, string | null>>;

export type EventParseResult = { ok: true; data: EventInput } | { ok: false; errors: EventFieldErrors };

const EVENT_FIELDS: readonly EventField[] = ["name", "startsOn", "endsOn", "timeZone", "venue", "description"];

/** Validates the event form. Returns the first message per field. */
export function parseEventInput(raw: RawEventInput): EventParseResult {
  const parsed = eventInputSchema.safeParse({
    name: raw.name ?? "",
    startsOn: raw.startsOn ?? "",
    endsOn: raw.endsOn ?? "",
    timeZone: raw.timeZone ?? "",
    venue: raw.venue ?? "",
    description: raw.description ?? "",
  });
  if (parsed.success) return { ok: true, data: parsed.data };

  const errors: EventFieldErrors = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && (EVENT_FIELDS as readonly string[]).includes(field) && !(field in errors)) {
      errors[field as EventField] = issue.message;
    }
  }
  return { ok: false, errors };
}

// ------------------------------------------------------------------------------------------
// Slugs
// ------------------------------------------------------------------------------------------

/**
 * URL slug for an event name, matching events_slug_format (lowercase words joined by "-",
 * 3 to 63 characters). `suffix` is appended to make it unique within the org.
 */
export function eventSlug(name: string, suffix?: string): string {
  const tail = suffix ? `-${suffix.toLowerCase().replace(/[^a-z0-9]+/g, "")}` : "";
  let base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (base.length < 3) base = base ? `event-${base}` : "event";
  base = base.slice(0, 63 - tail.length).replace(/-+$/g, "");
  return `${base}${tail}`;
}

// ------------------------------------------------------------------------------------------
// Organizer input
// ------------------------------------------------------------------------------------------

export const organizerInputSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter a valid email address.").max(254, "Enter a valid email address.")),
  role: z.enum(ORG_ROLES, "Choose owner, admin or staff."),
});

export type OrganizerInput = z.output<typeof organizerInputSchema>;
export type OrganizerFieldErrors = Partial<Record<"email" | "role", string>>;

export function parseOrganizerInput(raw: {
  email?: string | null;
  role?: string | null;
}): { ok: true; data: OrganizerInput } | { ok: false; errors: OrganizerFieldErrors } {
  const parsed = organizerInputSchema.safeParse({ email: raw.email ?? "", role: raw.role ?? "" });
  if (parsed.success) return { ok: true, data: parsed.data };
  const errors: OrganizerFieldErrors = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if ((field === "email" || field === "role") && !(field in errors)) errors[field] = issue.message;
  }
  return { ok: false, errors };
}
