"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireUser } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import { recommendationActionSchema, rpcAction, type RecommendationActionInput } from "@/lib/domain/recommendations";
import { createClient } from "@/lib/supabase/server";

export type RecommendationActionResult = { ok: true; message: string } | { ok: false; message: string };

const NOT_ALLOWED = errorMessage({ code: "NW003" });
const SUCCESS: Record<RecommendationActionInput["action"], string> = {
  save: "Saved. Find them in your saved list.",
  skip: "Skipped.",
  unsave: "Removed from your saved list.",
  unskip: "Skip undone. They are back in your recommendations.",
};
const NOT_AVAILABLE = "That person is not available to you in this event.";

function refresh() {
  revalidatePath("/recommendations");
  revalidatePath("/recommendations/saved");
}

/**
 * Skip, save or unsave one person (NET-04-2). Input is validated with zod. The database function
 * networking.set_recommendation_action() derives "me" from the session (never from the client),
 * checks that the person is in the same event and visible to the caller (otherwise NW005), and writes
 * the caller's own row in recommendation_actions.
 */
export async function updateRecommendation(input: {
  eventId: string;
  otherId: string;
  action: RecommendationActionInput["action"];
}): Promise<RecommendationActionResult> {
  await requireUser();
  const parsed = recommendationActionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That request was not valid. Refresh the page and try again." };
  const { eventId, otherId, action } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_recommendation_action", {
    p_event: eventId,
    p_other: otherId,
    p_action: rpcAction(action),
  });
  if (error) {
    // NW005: the person is in another event, unknown, hidden or blocked. One message for all, so
    // the answer never says which.
    if (error.code === "NW005") return { ok: false, message: NOT_AVAILABLE };
    return { ok: false, message: errorMessage(error) };
  }
  refresh();
  return { ok: true, message: SUCCESS[action] };
}

/** Brings back everyone the caller skipped in this event (saved people are untouched). */
export async function restoreSkipped(input: { eventId: string }): Promise<RecommendationActionResult> {
  await requireUser();
  const parsed = z.object({ eventId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "That request was not valid. Refresh the page and try again." };

  const supabase = await createClient();
  const { data: me } = await supabase.rpc("my_attendee_id", { event: parsed.data.eventId });
  if (!me) return { ok: false, message: NOT_ALLOWED };

  const { error } = await supabase
    .from("recommendation_actions")
    .delete()
    .eq("event_id", parsed.data.eventId)
    .eq("attendee_id", me)
    .eq("action", "skipped");
  if (error) return { ok: false, message: errorMessage(error) };
  refresh();
  return { ok: true, message: "Skipped people are back in your recommendations." };
}
