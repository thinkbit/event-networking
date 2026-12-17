"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/session";
import { feedbackErrorMessage, happenedInput, saveFeedbackInput } from "@/lib/domain/meeting-feedback";
import { firstIssue } from "@/lib/domain/tag-input";
import { createClient } from "@/lib/supabase/server";
import type { MeetingStatus } from "@/lib/supabase/types";

export type FeedbackResult = { ok: true; useful: boolean; note: string | null } | { ok: false; error: string };
export type HappenedResult = { ok: true; happened: boolean; status: MeetingStatus } | { ok: false; error: string };

/**
 * Saves the caller's rating of a finished meeting (useful or not, optional note). The input is
 * validated here; networking.save_meeting_feedback() does the real checks: the caller is one of the two
 * attendees, the meeting was not cancelled and its slot has ended (NW003 / NW004 / NW018). Saving again
 * replaces the rating. Nobody else can read it (RLS: own row only); organizers see totals.
 */
export async function saveMeetingFeedback(input: { meetingId: string; useful: string; note: string }): Promise<FeedbackResult> {
  await requireUser();
  const parsed = saveFeedbackInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_meeting_feedback", {
    p_meeting: parsed.data.meetingId,
    p_useful: parsed.data.useful,
    p_note: parsed.data.note,
  });
  if (error) return { ok: false, error: feedbackErrorMessage(error) };

  revalidatePath("/agenda");
  return { ok: true, useful: parsed.data.useful, note: parsed.data.note };
}

/**
 * Either attendee says whether a finished meeting happened. networking.set_meeting_happened() keeps
 * the answer on the caller's own row and sets the meeting's status (held, or no_show when nobody says it
 * happened); an organizer's mark is not overwritten, so the status returned may differ from the answer.
 */
export async function setMeetingHappened(input: { meetingId: string; happened: string }): Promise<HappenedResult> {
  await requireUser();
  const parsed = happenedInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_meeting_happened", {
    p_meeting: parsed.data.meetingId,
    p_happened: parsed.data.happened,
  });
  if (error) return { ok: false, error: feedbackErrorMessage(error) };

  revalidatePath("/agenda");
  revalidatePath("/contacts"); // a held meeting saves both people as contacts
  return { ok: true, happened: parsed.data.happened, status: data ?? (parsed.data.happened ? "held" : "no_show") };
}
