"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { loadMyAttendances } from "@/lib/attendee/attendance";
import { setActiveEventCookie } from "@/lib/attendee/event-cookie";
import { requireUser } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import { joinCodeSchema } from "@/lib/domain/profile-input";
import { createClient } from "@/lib/supabase/server";

export type JoinState = { error?: string };

/**
 * Joins the event with this join code (typed in, or from an invite link) through the join_event()
 * RPC, which links an invited row by confirmed email or, for open events, creates the attendee.
 * Joining twice returns the same attendee, so nothing new is created. On success the event becomes
 * the current one and the user lands on their profile for it, or first on the event's onboarding
 * questions when it has any (NET-03-5).
 */
export async function joinEvent(_prev: JoinState, formData: FormData): Promise<JoinState> {
  await requireUser();
  const parsed = joinCodeSchema.safeParse(formData.get("code")?.toString() ?? "");
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Enter a valid join code." };

  const before = await loadMyAttendances();
  const supabase = await createClient();
  const { data: attendeeId, error } = await supabase.rpc("join_event", { code: parsed.data });
  if (error || !attendeeId) {
    // Count the failure towards the per-user limit (10 in 15 minutes, then NW012). join_event cannot
    // record it itself because its error rolls back everything it wrote. Unknown, draft, closed and
    // uninvited codes all count the same way, so the limit reveals nothing about which events exist.
    if (error?.code !== "NW012") await supabase.rpc("record_join_failure");
    return { error: errorMessage(error) };
  }

  const { data: row, error: readError } = await supabase
    .from("attendees")
    .select("event_id")
    .eq("id", attendeeId)
    .maybeSingle();
  if (readError || !row) return { error: errorMessage(readError) };

  await setActiveEventCookie(row.event_id);
  revalidatePath("/", "layout");
  const alreadyJoined = before.some((a) => a.attendeeId === attendeeId);
  if (alreadyJoined) redirect("/profile?joined=already");

  // NET-03-5: when the organizer added onboarding questions (with answers to pick), they come first.
  const { data: options } = await supabase.from("onboarding_options").select("id").eq("event_id", row.event_id).limit(1);
  redirect(options && options.length > 0 ? "/onboarding?joined=new" : "/profile?joined=new");
}

const switchSchema = z.object({ eventId: z.uuid() });

/** Makes one of the user's joined events the current one, then opens the profile for it. */
export async function switchEvent(formData: FormData) {
  await requireUser();
  const parsed = switchSchema.safeParse({ eventId: formData.get("eventId")?.toString() });
  if (!parsed.success) redirect("/");

  // Only an event the user has joined can become current; the cookie alone is never trusted.
  const mine = await loadMyAttendances();
  if (!mine.some((a) => a.event.id === parsed.data.eventId)) redirect("/");

  await setActiveEventCookie(parsed.data.eventId);
  revalidatePath("/", "layout");
  redirect("/profile");
}
