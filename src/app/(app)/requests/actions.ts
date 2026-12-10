"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { loadMyAttendances } from "@/lib/attendee/attendance";
import { requireUser } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import { answerRequestInput, requestErrorMessage, sendRequestInput } from "@/lib/domain/meeting-requests";
import { firstIssue } from "@/lib/domain/tag-input";
import { loadBusySlotIds } from "@/lib/meetings/requests";
import { createClient } from "@/lib/supabase/server";

export type RequestFormState = { error?: string };

function text(formData: FormData, key: string): string {
  return formData.get(key)?.toString() ?? "";
}

/** Shows the new state on /requests: the lists are re-read and the notice names what happened. */
function done(result: "sent" | "accepted" | "declined"): never {
  revalidatePath("/requests");
  redirect(`/requests?result=${result}`);
}

/**
 * Sends a meeting request. The sender is always the signed-in user's own attendee row in the slot's
 * event (request_meeting() derives it from the session), so nothing posted can name another sender.
 * Group rules, blocks, visibility and "same event" are enforced by the database (NW003, NW005, NW006).
 */
export async function sendRequest(_prev: RequestFormState, formData: FormData): Promise<RequestFormState> {
  await requireUser();
  const parsed = sendRequestInput.safeParse({
    toAttendeeId: text(formData, "toAttendeeId"),
    slotId: text(formData, "slotId"),
    message: text(formData, "message"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { toAttendeeId, slotId, message } = parsed.data;

  const supabase = await createClient();

  // Friendly early answer when the slot is taken for either person. Not a guard: the receiver's
  // accept_meeting_request() checks again and the unique indexes make double-booking impossible.
  const slot = await supabase.from("slots").select("event_id").eq("id", slotId).maybeSingle();
  if (slot.error) return { error: requestErrorMessage(slot.error) };
  if (!slot.data) return { error: errorMessage({ code: "NW005" }) };
  const eventId = slot.data.event_id;
  const me = (await loadMyAttendances()).find((a) => a.event.id === eventId)?.attendeeId;
  if (!me) return { error: errorMessage({ code: "NW003" }) };
  if (me === toAttendeeId) return { error: "You cannot request a meeting with yourself." };
  const busy = new Set([...(await loadBusySlotIds(me)), ...(await loadBusySlotIds(toAttendeeId))]);
  if (busy.has(slotId)) return { error: errorMessage({ code: "NW001" }) };

  const { error } = await supabase.rpc("request_meeting", { p_to_attendee: toAttendeeId, p_slot: slotId, p_message: message });
  if (error) return { error: requestErrorMessage(error) };

  done("sent");
}

async function answer(
  rpc: "accept_meeting_request" | "decline_meeting_request",
  formData: FormData,
): Promise<RequestFormState> {
  await requireUser();
  const parsed = answerRequestInput.safeParse({ requestId: text(formData, "requestId") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { error } =
    rpc === "accept_meeting_request"
      ? await supabase.rpc("accept_meeting_request", { request_id: parsed.data.requestId })
      : await supabase.rpc("decline_meeting_request", { p_request: parsed.data.requestId });
  if (error) {
    // The list may be stale (answered elsewhere, expired): refresh it along with the message.
    revalidatePath("/requests");
    return { error: requestErrorMessage(error) };
  }

  done(rpc === "accept_meeting_request" ? "accepted" : "declined");
}

/** The receiver accepts: the database books the slot and assigns a free table (NW001, NW002, NW004). */
export async function acceptRequest(_prev: RequestFormState, formData: FormData): Promise<RequestFormState> {
  return answer("accept_meeting_request", formData);
}

/** The receiver declines (NW004 when it was already answered). */
export async function declineRequest(_prev: RequestFormState, formData: FormData): Promise<RequestFormState> {
  return answer("decline_meeting_request", formData);
}
