"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth/session";
import { cancelMeetingInput, proposeTimeInput, requestErrorMessage } from "@/lib/domain/meeting-requests";
import { firstIssue } from "@/lib/domain/tag-input";
import { createClient } from "@/lib/supabase/server";

export type AgendaFormState = { error?: string };

function text(formData: FormData, key: string): string {
  return formData.get(key)?.toString() ?? "";
}

/**
 * Cancels a scheduled meeting. Either attendee may; the database checks it (NW003 for anyone else,
 * NW004 when it is not scheduled any more), frees the slot and table and queues a
 * `meeting.cancelled` outbox row for the other attendee.
 */
export async function cancelMeeting(_prev: AgendaFormState, formData: FormData): Promise<AgendaFormState> {
  await requireUser();
  const parsed = cancelMeetingInput.safeParse({ meetingId: text(formData, "meetingId") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_meeting", { p_meeting: parsed.data.meetingId });
  if (error) {
    revalidatePath("/agenda");
    return { error: requestErrorMessage(error) };
  }

  revalidatePath("/agenda");
  revalidatePath("/requests");
  redirect("/agenda?result=cancelled");
}

/**
 * Proposes a new time for a scheduled meeting: a new pending request linked to the meeting that
 * moves it when the other attendee accepts. The sender is the signed-in user (derived by the
 * database), never a posted id.
 */
export async function proposeNewTime(_prev: AgendaFormState, formData: FormData): Promise<AgendaFormState> {
  await requireUser();
  const parsed = proposeTimeInput.safeParse({
    meetingId: text(formData, "meetingId"),
    slotId: text(formData, "slotId"),
    message: text(formData, "message"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.rpc("propose_new_time", {
    p_meeting: parsed.data.meetingId,
    p_slot: parsed.data.slotId,
    p_message: parsed.data.message,
  });
  if (error) return { error: requestErrorMessage(error) };

  revalidatePath("/requests");
  redirect("/requests?result=proposed");
}
