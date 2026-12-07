/**
 * Route access rules used by src/proxy.ts. Keep these lists in sync with the app/ folder.
 */

/**
 * Routes reachable without signing in. A prefix also covers its sub-paths.
 * This app has no public pages: attendees sign in (email code or Google) and join with a code.
 * If you ever add one, it must read data only through a narrow SECURITY DEFINER RPC.
 */
export const PUBLIC_ROUTES = ["/login", "/auth", "/forbidden"] as const;

/** Routes that require the platform admin role (networking.user_roles). */
export const ADMIN_ROUTES = ["/admin"] as const;

/** Routes that require at least one org role (networking.org_roles). */
export const ORGANIZER_ROUTES = ["/organize"] as const;

function matches(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.some((p) => matches(pathname, p));
}

export function isAdminRoute(pathname: string): boolean {
  return ADMIN_ROUTES.some((p) => matches(pathname, p));
}

export function isOrganizerRoute(pathname: string): boolean {
  return ORGANIZER_ROUTES.some((p) => matches(pathname, p));
}

/**
 * Sanitizes a post-login redirect target to prevent open redirects:
 * only same-origin absolute paths are allowed.
 */
export function safeNextPath(next: string | null | undefined, fallback = "/"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) {
    return fallback;
  }
  return next;
}
