"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireOrganizer } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import {
  LAST_OWNER_MESSAGE,
  canAssignOrgRole,
  isOrgRole,
  lastOwnerError,
  parseOrganizerInput,
  type OrganizerFieldErrors,
} from "@/lib/domain/events";
import { loadMyOrgs } from "@/lib/organizer/events";
import { createClient } from "@/lib/supabase/server";
import type { OrgRole } from "@/lib/supabase/types";

/** `status: 403` marks a caller who may not do this; nothing was changed. */
export type OrganizerFormState = { ok?: boolean; errors?: OrganizerFieldErrors; error?: string; status?: 403 };
export type OrganizerRowState = { ok?: boolean; error?: string; status?: 403 };

const idSchema = z.uuid();
const PAGE = "/organize/events/organizers";

/** The caller's role in `orgId`, or null when they are not staff there. */
async function myRoleIn(orgId: string): Promise<OrgRole | null> {
  const orgs = await loadMyOrgs();
  return orgs.find((o) => o.orgId === orgId)?.role ?? null;
}

/** Adds an existing account (by email) as owner, admin or staff. Owners grant owner; admins grant admin/staff. */
export async function addOrganizer(_prev: OrganizerFormState, formData: FormData): Promise<OrganizerFormState> {
  await requireOrganizer();
  const orgId = idSchema.safeParse(formData.get("orgId")?.toString());
  if (!orgId.success) return { error: errorMessage({ code: "NW005" }), status: 403 };

  const parsed = parseOrganizerInput({
    email: formData.get("email")?.toString(),
    role: formData.get("role")?.toString(),
  });
  if (!parsed.ok) return { errors: parsed.errors };

  const actor = await myRoleIn(orgId.data);
  if (!canAssignOrgRole(actor, parsed.data.role)) {
    return {
      errors: {
        role: parsed.data.role === "owner" ? "Only owners can add owners." : "Only owners and admins can add organizers.",
      },
      status: 403,
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("add_org_role", {
    org: orgId.data,
    member_email: parsed.data.email,
    member_role: parsed.data.role,
  });
  if (error) {
    if (error.code === "NW005") {
      return { errors: { email: "No account uses this email yet. Ask them to sign in once, then add them." } };
    }
    if (error.code === "23505") return { errors: { email: "This person is already an organizer here." } };
    if (error.code === "22023") return { errors: { role: "Choose owner, admin or staff." } };
    return { error: errorMessage(error) };
  }

  revalidatePath(PAGE);
  return { ok: true };
}

/** Loads the org_roles row a row action targets and checks what the caller may do with it. */
async function targetRow(formData: FormData) {
  const roleId = idSchema.safeParse(formData.get("roleId")?.toString());
  if (!roleId.success) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("org_roles").select("id, org_id, role").eq("id", roleId.data).maybeSingle();
  if (!data) return null;
  const actor = await myRoleIn(data.org_id);
  if (!actor) return null; // not staff of this org (e.g. a platform admin): treat as not found
  const { count } = await supabase
    .from("org_roles")
    .select("id", { count: "exact", head: true })
    .eq("org_id", data.org_id)
    .eq("role", "owner");
  return { row: data, actor, ownerCount: count ?? 0, supabase };
}

/** Changes an organizer's role. The last owner cannot be demoted. */
export async function changeOrganizerRole(_prev: OrganizerRowState, formData: FormData): Promise<OrganizerRowState> {
  await requireOrganizer();
  const role = formData.get("role")?.toString();
  if (!isOrgRole(role)) return { error: "Choose owner, admin or staff." };

  const target = await targetRow(formData);
  if (!target) return { error: errorMessage({ code: "NW005" }), status: 403 };
  const { row, actor, ownerCount, supabase } = target;
  if (!canAssignOrgRole(actor, row.role) || !canAssignOrgRole(actor, role)) {
    return {
      error: row.role === "owner" || role === "owner" ? "Only owners can change owner roles." : errorMessage({ code: "NW003" }),
      status: 403,
    };
  }
  if (row.role === role) return { ok: true };
  const lastOwner = lastOwnerError(row.role, role, ownerCount);
  if (lastOwner) return { error: lastOwner };

  const { data, error } = await supabase.from("org_roles").update({ role }).eq("id", row.id).select("id");
  if (error) return { error: error.code === "23514" ? LAST_OWNER_MESSAGE : errorMessage(error) };
  if (!data || data.length === 0) return { error: errorMessage({ code: "NW003" }), status: 403 };

  revalidatePath(PAGE);
  return { ok: true };
}

/** Removes an organizer. The last owner cannot be removed. */
export async function removeOrganizer(_prev: OrganizerRowState, formData: FormData): Promise<OrganizerRowState> {
  await requireOrganizer();
  const target = await targetRow(formData);
  if (!target) return { error: errorMessage({ code: "NW005" }), status: 403 };
  const { row, actor, ownerCount, supabase } = target;
  if (!canAssignOrgRole(actor, row.role)) {
    return { error: row.role === "owner" ? "Only owners can remove owners." : errorMessage({ code: "NW003" }), status: 403 };
  }
  const lastOwner = lastOwnerError(row.role, null, ownerCount);
  if (lastOwner) return { error: lastOwner };

  const { data, error } = await supabase.from("org_roles").delete().eq("id", row.id).select("id");
  if (error) return { error: error.code === "23514" ? LAST_OWNER_MESSAGE : errorMessage(error) };
  if (!data || data.length === 0) return { error: errorMessage({ code: "NW003" }), status: 403 };

  revalidatePath(PAGE);
  return { ok: true };
}
