"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { setActiveEventCookie } from "@/lib/attendee/event-cookie";
import { requireUser } from "@/lib/auth/session";
import { saveContactErrorMessage, saveContactInput, updateNoteInput } from "@/lib/domain/contacts";
import { errorMessage } from "@/lib/domain/errors";
import { firstIssue } from "@/lib/domain/tag-input";
import { createClient } from "@/lib/supabase/server";

export type SaveContactState = { error?: string };
export type NoteResult = { ok: true; note: string | null } | { ok: false; error: string };

/**
 * Saves the person whose badge code was entered, pasted or scanned (the badge QR links here with
 * the code filled in; opening the link never saves by itself, the button does). The code is
 * validated here; networking.save_contact_by_badge() does the real check (same event as the caller's
 * attendee row, not blocked, never yourself) and is safe to repeat: a second scan updates nothing
 * and never duplicates. If the badge belongs to another event of the caller's, that event becomes
 * the current one so the new contact is in the list they land on.
 */
export async function saveContactByCode(_prev: SaveContactState, formData: FormData): Promise<SaveContactState> {
  await requireUser();
  const parsed = saveContactInput.safeParse({ code: formData.get("code")?.toString() ?? "" });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data: contactId, error } = await supabase.rpc("save_contact_by_badge", { code: parsed.data.code });
  if (error) {
    // A wrong code counts towards the per-user limit (10 in 15 minutes, then NW015 for every code).
    // save_contact_by_badge cannot record it itself: its error rolls back everything it wrote.
    if (error.code === "NW005") await supabase.rpc("record_badge_failure");
    return { error: saveContactErrorMessage(error) };
  }

  // The contact is saved at this point; the cookie is a convenience, so a missing id or row just skips it.
  if (contactId) {
    const { data: row } = await supabase.from("contacts").select("event_id").eq("id", contactId).maybeSingle();
    if (row?.event_id) await setActiveEventCookie(row.event_id);
  }

  revalidatePath("/contacts");
  redirect("/contacts?result=saved");
}

/**
 * Saves the caller's private note on one of their contacts (empty clears it). RLS lets only the
 * owner update their own contact rows and the guard trigger lets only `note` change, so a contact id
 * that is not the caller's matches no row and answers "not allowed", the same as one that does not exist.
 */
export async function updateContactNote(input: { contactId: string; note: string }): Promise<NoteResult> {
  await requireUser();
  const parsed = updateNoteInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("contacts")
    .update({ note: parsed.data.note })
    .eq("id", parsed.data.contactId)
    .select("id");
  if (error) return { ok: false, error: errorMessage(error) };
  if (!data || data.length === 0) return { ok: false, error: errorMessage({ code: "NW003" }) };

  revalidatePath("/contacts");
  return { ok: true, note: parsed.data.note };
}
