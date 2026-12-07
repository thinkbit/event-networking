import { cache } from "react";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { hasRole, normalizeRole, type Role } from "./roles";

export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  /** Platform role (networking.user_roles). */
  role: Role;
  /** True when the user holds at least one org role (owner/admin/staff) anywhere. Navigation only. */
  isOrganizer: boolean;
};

/**
 * Returns the signed-in user with their platform role and organizer flag, or null. Server-only.
 * Cached per request, so calling it from several components costs one lookup.
 * Any email domain may sign in: attendees are external people. Access to data is decided by RLS.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return null;

  const [{ data: roleRow }, { count: orgRoleCount }] = await Promise.all([
    supabase.from("user_roles").select("role").eq("user_id", user.id).maybeSingle(),
    supabase.from("org_roles").select("id", { count: "exact", head: true }).eq("profile_id", user.id),
  ]);

  const meta = user.user_metadata ?? {};
  return {
    id: user.id,
    email: user.email,
    name: String(meta.full_name ?? meta.name ?? user.email.split("@")[0]),
    avatarUrl: typeof meta.avatar_url === "string" ? meta.avatar_url : null,
    role: normalizeRole(roleRow?.role),
    isOrganizer: (orgRoleCount ?? 0) > 0,
  };
});

/** Use in pages/actions that need a signed-in user. Redirects to /login otherwise. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** Use in platform-admin pages/actions. Redirects to /forbidden if the role does not match. */
export async function requireRole(required: Role | readonly Role[]): Promise<CurrentUser> {
  const user = await requireUser();
  if (!hasRole(user.role, required)) redirect("/forbidden");
  return user;
}

/**
 * Use in /organize pages. Only checks that the user is staff of SOME organization; every query and
 * action must still be scoped to an event the user manages (RLS: networking.can_manage_event).
 */
export async function requireOrganizer(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!user.isOrganizer) redirect("/forbidden");
  return user;
}
