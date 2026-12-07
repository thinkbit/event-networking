/**
 * Two kinds of roles:
 * - PLATFORM role, stored in networking.user_roles (one row per user). Users without a row are
 *   "user". "admin" = operators of the app, read-only across all organizations.
 * - ORG roles (owner | admin | staff) in networking.org_roles, per organization. Anyone with at least
 *   one org role is an organizer and sees the "Organize" section. Check per event with
 *   networking.can_manage_event(event_id) in SQL; the UI flag is only for navigation.
 * Attendees are any signed-in user with a joined networking.attendees row; they need no role.
 */

export const ROLES = ["admin", "user"] as const;
export type Role = (typeof ROLES)[number];

export const DEFAULT_ROLE: Role = "user";

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** Maps a raw DB value (or null when no row exists) to a valid role. */
export function normalizeRole(value: unknown): Role {
  return isRole(value) ? value : DEFAULT_ROLE;
}

/** True when `role` satisfies `required`. Platform admins satisfy every requirement. */
export function hasRole(role: Role | null | undefined, required: Role | readonly Role[]): boolean {
  if (!role) return false;
  if (role === "admin") return true;
  const list: readonly Role[] = typeof required === "string" ? [required] : required;
  return list.includes(role);
}

export function roleLabel(role: Role, isOrganizer = false): string {
  if (role === "admin") return "Platform admin";
  return isOrganizer ? "Organizer" : "Attendee";
}
