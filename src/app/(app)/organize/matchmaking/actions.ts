"use server";

import { revalidatePath } from "next/cache";

import { requireOrganizer } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import { matchmakingWeightsInput, pinInput, unpinInput } from "@/lib/domain/matchmaking-settings";
import { createClient } from "@/lib/supabase/server";

/**
 * Organizer actions for matchmaking (NET-04-5): weights and pins. Every action checks the session,
 * validates its input with zod (safeParse: a ZodError would repeat the rejected value) and writes
 * through RLS, which only lets OWNERS and ADMINS of the event's organization write: staff get the
 * standard "not allowed" answer. Messages are fixed; database text is never shown.
 */

export type ActionResult = { ok: true; message: string } | { ok: false; message: string };

const NOT_ALLOWED: ActionResult = { ok: false, message: "Only owners and admins can change matchmaking. Staff can preview recommendations." };
const INVALID: ActionResult = { ok: false, message: "That request was not valid. Refresh the page and try again." };

function done(message: string): ActionResult {
  revalidatePath("/organize/matchmaking");
  // Attendees' lists read the weights and pins on every request; this keeps any cached shell fresh.
  revalidatePath("/recommendations", "layout");
  return { ok: true, message };
}

/** Saves the three weights (0 to 5) of an event. Owners and admins only. */
export async function saveWeights(input: {
  eventId: string;
  sharedInterest: number;
  offerMeetsSeek: number;
  groupPair: number;
}): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = matchmakingWeightsInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? INVALID.message };
  const { eventId, sharedInterest, offerMeetsSeek, groupPair } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.from("matchmaking_settings").upsert(
    {
      event_id: eventId,
      weight_shared_interest: sharedInterest,
      weight_offer_meets_seek: offerMeetsSeek,
      weight_group_pair: groupPair,
    },
    { onConflict: "event_id" },
  );
  if (error) return error.code === "42501" ? NOT_ALLOWED : { ok: false, message: errorMessage(error) };
  return done("Weights saved. Recommendations use them from now on.");
}

/** Recommends `attendeeId` to everyone in `groupId`. Owners and admins only. */
export async function pinPerson(input: { eventId: string; attendeeId: string; groupId: string }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = pinInput.safeParse(input);
  if (!parsed.success) return INVALID;
  const { eventId, attendeeId, groupId } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase
    .from("matchmaking_pins")
    .insert({ event_id: eventId, attendee_id: attendeeId, to_group_id: groupId });
  if (error) {
    if (error.code === "42501") return NOT_ALLOWED;
    if (error.code === "23505") return { ok: false, message: "That person is already featured to this group." };
    // Foreign key: the person or the group is not in this event.
    if (error.code === "23503") return { ok: false, message: "That person or group is not in this event." };
    return { ok: false, message: errorMessage(error) };
  }
  return done("Pinned. They now appear first for that group, with a Featured label.");
}

/** Removes a pin. Owners and admins only. */
export async function unpinPerson(input: { eventId: string; pinId: string }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = unpinInput.safeParse(input);
  if (!parsed.success) return INVALID;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("matchmaking_pins")
    .delete()
    .eq("event_id", parsed.data.eventId)
    .eq("id", parsed.data.pinId)
    .select("id");
  if (error) return { ok: false, message: errorMessage(error) };
  // RLS hides rows the caller may not delete: nothing deleted means not allowed (or already gone).
  if (!data || data.length === 0) return NOT_ALLOWED;
  return done("Pin removed.");
}
