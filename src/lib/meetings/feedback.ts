import { toMyFeedback, type FeedbackRow, type MyFeedback, type OutcomeSummary, parseOutcomeSummary } from "@/lib/domain/meeting-feedback";
import { errorMessage } from "@/lib/domain/errors";
import { createClient } from "@/lib/supabase/server";

/**
 * Reads for meeting feedback (NET-07-5), all through RLS as the signed-in user. Server-only.
 *
 * Raw feedback rows are private: the only policy on `meeting_feedback` is "my own row", so even an
 * organizer or platform admin reading the table gets nothing back. Organizers use the aggregate
 * `meeting_outcome_summary()` instead.
 */

/** The caller's own feedback on some meetings, by meeting id. Meetings without feedback are not in the map. */
export async function loadMyFeedback(eventId: string, myAttendeeId: string, meetingIds: readonly string[]): Promise<Map<string, MyFeedback>> {
  if (meetingIds.length === 0) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("meeting_feedback")
    .select("meeting_id, useful, happened, note")
    .eq("event_id", eventId)
    .eq("attendee_id", myAttendeeId)
    .in("meeting_id", [...meetingIds]);
  if (error) throw new Error("Could not load your feedback.");
  return new Map((data ?? []).map((row: FeedbackRow) => [row.meeting_id, toMyFeedback(row)]));
}

export type OutcomeSummaryResult =
  | { ok: true; summary: OutcomeSummary }
  | { ok: false; forbidden: boolean; message: string };

/** Organizers: held / no-show counts and the ratings total of one event. Counts only, never notes or names. */
export async function fetchOutcomeSummary(eventId: string): Promise<OutcomeSummaryResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("meeting_outcome_summary", { p_event: eventId });
  if (error) return { ok: false, forbidden: error.code === "NW003", message: errorMessage(error) };
  try {
    return { ok: true, summary: parseOutcomeSummary(data) };
  } catch {
    return { ok: false, forbidden: false, message: "The summary returned unexpected data." };
  }
}
