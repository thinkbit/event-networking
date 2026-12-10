"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireUser } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import { recommendationActionSchema, storedAction } from "@/lib/domain/recommendations";
import { createClient } from "@/lib/supabase/server";

export type RecommendationActionResult = { ok: true; message: string } | { ok: false; message: string };

const NOT_ALLOWED = errorMessage({ code: "NW003" });

function refresh() {
  revalidatePath("/recommendations");
  revalidatePath("/recommendations/saved");
}

/**
 * Skip, save or unsave one person (NET-04-2). Input is validated with zod; "me" is the caller's own
 * joined row in that event (networking.my_attendee_id), never an id from the client. Rows go to
 * recommendation_actions under RLS: only the caller's own rows, and only people they may see.
 */
export async function updateRecommendation(input: {
  eventId: string;
  otherId: string;
  action: "save" | "skip" | "unsave";
}): Promise<RecommendationActionResult> {
  await requireUser();
  const parsed = recommendationActionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That request was not valid. Refresh the page and try again." };
  const { eventId, otherId, action } = parsed.data;

  const supabase = await createClient();
  const { data: me } = await supabase.rpc("my_attendee_id", { event: eventId });
  if (!me || me === otherId) return { ok: false, message: NOT_ALLOWED };

  if (action === "unsave") {
    const { error } = await supabase
      .from("recommendation_actions")
      .delete()
      .eq("attendee_id", me)
      .eq("other_attendee_id", otherId)
      .eq("action", "saved");
    if (error) return { ok: false, message: errorMessage(error) };
    refresh();
    return { ok: true, message: "Removed from your saved list." };
  }

  const { error } = await supabase.from("recommendation_actions").upsert(
    { event_id: eventId, attendee_id: me, other_attendee_id: otherId, action: storedAction(action) },
    { onConflict: "attendee_id,other_attendee_id" },
  );
  if (error) return { ok: false, message: errorMessage(error) };
  refresh();
  return { ok: true, message: action === "save" ? "Saved. Find them in your saved list." : "Skipped. We will not recommend them again." };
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
    .eq("attendee_id", me)
    .eq("action", "skipped");
  if (error) return { ok: false, message: errorMessage(error) };
  refresh();
  return { ok: true, message: "Skipped people are back in your recommendations." };
}
