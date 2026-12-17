"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { loadMyAttendances } from "@/lib/attendee/attendance";
import { requireUser } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import { answerRequestInput, requestErrorMessage, sendRequestInput, slotHasPassed } from "@/lib/domain/meeting-requests";
import { firstIssue } from "@/lib/domain/tag-input";
import { loadRequestLimits } from "@/lib/meetings/limits";
import { loadBusySlotIds, loadRequestSlotEnd } from "@/lib/meetings/requests";
import { createClient } from "@/lib/supabase/server";

export type RequestFormState = { error?: string };

function text(formData: FormData, key: string): string {
  return formData.get(key)?.toString() ?? "";
}

/** Shows the new state on /requests: the lists are re-read and the notice names what happened. */
function done(result: "sent" | "accepted" | "declined" | "cancelled"): never {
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
  if (error) {
    // NW016 / NW017: the organizer's request limits (NET-06-5). Name the limit and its number.
    const limits = error.code === "NW016" || error.code === "NW017" ? await loadRequestLimits(eventId) : null;
    return { error: requestErrorMessage(error, limits) };
  }

  done("sent");
}

async function answer(
  rpc: "accept_meeting_request" | "decline_meeting_request" | "cancel_meeting_request",
  formData: FormData,
): Promise<RequestFormState> {
  await requireUser();
  const parsed = answerRequestInput.safeParse({ requestId: text(formData, "requestId") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const requestId = parsed.data.requestId;

  // A request for a slot that is over shows as expired and cannot be accepted any more.
  if (rpc === "accept_meeting_request") {
    const endsAt = await loadRequestSlotEnd(requestId);
    if (endsAt && slotHasPassed(endsAt, new Date())) {
      revalidatePath("/requests");
      return { error: errorMessage({ code: "NW004" }) };
    }
  }

  const supabase = await createClient();
  const { error } =
    rpc === "accept_meeting_request"
      ? await supabase.rpc("accept_meeting_request", { request_id: requestId })
      : rpc === "decline_meeting_request"
        ? await supabase.rpc("decline_meeting_request", { p_request: requestId })
        : await supabase.rpc("cancel_meeting_request", { p_request: requestId });
  if (error) {
    // The list may be stale (answered elsewhere, expired): refresh it along with the message.
    revalidatePath("/requests");
    return { error: requestErrorMessage(error) };
  }

  revalidatePath("/agenda");
  done(rpc === "accept_meeting_request" ? "accepted" : rpc === "decline_meeting_request" ? "declined" : "cancelled");
}

/** The receiver accepts: the database books the slot (or moves the meeting) and assigns a free table (NW001, NW002, NW004). */
export async function acceptRequest(_prev: RequestFormState, formData: FormData): Promise<RequestFormState> {
  return answer("accept_meeting_request", formData);
}

/** The receiver declines (NW004 when it was already answered). */
export async function declineRequest(_prev: RequestFormState, formData: FormData): Promise<RequestFormState> {
  return answer("decline_meeting_request", formData);
}

/** The sender withdraws a request that nobody answered yet (NW003 for anyone else, NW004 once answered). */
export async function cancelRequest(_prev: RequestFormState, formData: FormData): Promise<RequestFormState> {
  return answer("cancel_meeting_request", formData);
}
