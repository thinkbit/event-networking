"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireUser } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import { createClient } from "@/lib/supabase/server";

export type ShareNoteState = { ok: boolean; message: string } | null;

const schema = z.object({
  contactId: z.uuid(),
  shared: z.enum(["true", "false"]),
});

/**
 * A sponsor or exhibitor chooses whether the note they wrote about one contact appears in their
 * lead report. Only the owner of the contact can change it: the update runs as the signed-in user,
 * so RLS (contacts_update_owner) matches no row for anyone else's contact, and the answer is the
 * same "not found" message either way.
 */
export async function setNoteShared(_previous: ShareNoteState, formData: FormData): Promise<ShareNoteState> {
  await requireUser();

  const parsed = schema.safeParse({ contactId: formData.get("contactId"), shared: formData.get("shared") });
  if (!parsed.success) return { ok: false, message: "That contact is not valid." };
  const shared = parsed.data.shared === "true";

  // The sign-in was checked above (a redirect must not be caught). From here a thrown error
  // (network, cookies) becomes a fixed message, never the error text.
  let updated: { id: string }[] | null = null;
  let error: { code?: string | null } | null;
  try {
    const supabase = await createClient();
    ({ data: updated, error } = await supabase
      .from("contacts")
      .update({ note_shared: shared })
      .eq("id", parsed.data.contactId)
      .select("id"));
  } catch {
    return { ok: false, message: errorMessage(null) };
  }
  if (error) return { ok: false, message: errorMessage(error) };
  if (!updated || updated.length === 0) return { ok: false, message: "We could not find that contact." };

  revalidatePath("/leads");
  revalidatePath("/organize/leads", "layout");
  return {
    ok: true,
    message: shared ? "The note is now shared with the organizers." : "The note is private again.",
  };
}
