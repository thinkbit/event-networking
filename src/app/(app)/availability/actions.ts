"use server";

import { revalidatePath } from "next/cache";

import { loadMyAttendances } from "@/lib/attendee/attendance";
import { requireUser } from "@/lib/auth/session";
import { availabilityErrorMessage, availabilityInput } from "@/lib/domain/availability";
import { firstIssue } from "@/lib/domain/tag-input";
import { createClient } from "@/lib/supabase/server";

export type AvailabilityFormState = { error?: string; ok?: boolean };

function text(formData: FormData, key: string): string {
  return formData.get(key)?.toString() ?? "";
}

/**
 * Blocks (`blocked=true`) or unblocks (`blocked=false`) one slot for the signed-in attendee. Only the
 * slot id is posted: the event comes from the slot and the attendee row from the session, so nobody
 * can change someone else's availability. The database re-checks everything: RLS (own rows only),
 * NW020 when the attendee has a scheduled meeting in that slot (cancel it first).
 */
export async function setSlotAvailability(_prev: AvailabilityFormState, formData: FormData): Promise<AvailabilityFormState> {
  await requireUser();
  const parsed = availabilityInput.safeParse({ slotId: text(formData, "slotId"), blocked: text(formData, "blocked") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { slotId, blocked } = parsed.data;

  const supabase = await createClient();
  const slot = await supabase.from("slots").select("id, event_id, starts_at").eq("id", slotId).maybeSingle();
  if (slot.error) return { error: availabilityErrorMessage(slot.error) };
  const found = slot.data;
  if (!found) return { error: availabilityErrorMessage({ code: "23503" }) };
  if (new Date(found.starts_at).getTime() <= Date.now()) {
    return { error: "This time has already started, so it can no longer be changed." };
  }

  const attendance = (await loadMyAttendances()).find((a) => a.event.id === found.event_id);
  if (!attendance) return { error: availabilityErrorMessage({ code: "NW003" }) };

  const { error } = blocked
    ? await supabase
        .from("availability_blocks")
        .insert({ event_id: attendance.event.id, attendee_id: attendance.attendeeId, slot_id: slotId })
    : await supabase.from("availability_blocks").delete().eq("attendee_id", attendance.attendeeId).eq("slot_id", slotId);

  revalidatePath("/availability");
  // Blocking expires pending requests for that slot.
  if (blocked) revalidatePath("/requests");
  // 23505: already blocked (another tab, a double click); the result is what the attendee asked for.
  if (error && !(blocked && error.code === "23505")) return { error: availabilityErrorMessage(error) };
  return { ok: true };
}
