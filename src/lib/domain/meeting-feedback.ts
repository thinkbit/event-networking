/**
 * Meeting feedback and "did the meeting happen?" (NET-07-5). Pure rules, no I/O. The database decides
 * and enforces all of it (save_meeting_feedback, set_meeting_happened, meeting_outcome_summary); the
 * functions here mirror those rules for the screens and are pinned to them by tests:
 *
 *  - feedback and "happened" are possible only after the meeting's slot ended and not for a cancelled
 *    meeting (NW018 / NW004);
 *  - the meeting status follows the attendees' answers: held if anyone says it happened, no_show if
 *    answers exist and nobody does; an organizer's mark is not overwritten (nextStatus);
 *  - rating and note are private to the attendee who gave them; organizers see totals only, and the
 *    useful / not useful split only from MIN_RATINGS_FOR_SPLIT ratings.
 */
import { z } from "zod";

import type { MeetingStatus } from "@/lib/supabase/types";
import { normalizeNote } from "./contacts";
import { errorMessage } from "./errors";
import { percentWithOneDecimal } from "./numbers";
import { charLength } from "./profile-input";

export const FEEDBACK_NOTE_MAX_LENGTH = 1000;

/** Below this many ratings the organizer summary withholds the useful / not useful split (SQL: 3). */
export const MIN_RATINGS_FOR_SPLIT = 3;

/** Never even normalize something absurd (a pasted file); far above the real limit. */
const RAW_INPUT_LIMIT = 20_000;

/** A meeting is over once its slot's end is not in the future (the database raises NW018 while ends_at > now()). */
export function hasEnded(endsAt: Date | string, now: Date = new Date()): boolean {
  return new Date(endsAt).getTime() <= now.getTime();
}

/** Feedback and "did it happen?" open when the slot ended, unless the meeting was cancelled. */
export function canGiveFeedback(meeting: { status: MeetingStatus; endsAt: string }, now: Date = new Date()): boolean {
  return meeting.status !== "cancelled" && hasEnded(meeting.endsAt, now);
}

export type Outcome = "held" | "no_show";

/**
 * What the attendees' own answers say: held if anyone says it happened, no_show if there are answers and
 * nobody says it did, null if nobody answered. Mirrors networking._meeting_answered_outcome().
 */
export function answeredOutcome(answers: readonly (boolean | null | undefined)[]): Outcome | null {
  if (answers.some((a) => a === true)) return "held";
  if (answers.some((a) => a === false)) return "no_show";
  return null;
}

/**
 * The meeting's status after an attendee answers, given the answers before and after. Only a meeting that
 * is still `scheduled`, or whose status still equals what the earlier answers meant, moves: an organizer's
 * mark stands. Mirrors the rule in networking.set_meeting_happened().
 */
export function nextStatus(
  current: MeetingStatus,
  answersBefore: readonly (boolean | null | undefined)[],
  answersAfter: readonly (boolean | null | undefined)[],
): MeetingStatus {
  const before = answeredOutcome(answersBefore);
  const after = answeredOutcome(answersAfter);
  if (after === null) return current;
  return current === "scheduled" || current === before ? after : current;
}

/**
 * Splits an agenda into meetings still to come and meetings that are over (including held and no-show
 * ones, which can no longer be cancelled or moved). Cancelled meetings are in neither.
 */
export function splitUpcomingPast<T extends { status: MeetingStatus; endsAt: string }>(
  meetings: readonly T[],
  now: Date = new Date(),
): { upcoming: T[]; past: T[] } {
  const upcoming: T[] = [];
  const past: T[] = [];
  for (const meeting of meetings) {
    if (meeting.status === "cancelled") continue;
    if (meeting.status === "scheduled" && !hasEnded(meeting.endsAt, now)) upcoming.push(meeting);
    else past.push(meeting);
  }
  return { upcoming, past };
}

/** How an attendee sees the meeting's outcome. */
export const OUTCOME_LABELS = { scheduled: "Not marked yet", held: "Held", no_show: "Did not happen" } as const;

export function outcomeLabel(status: MeetingStatus): string {
  return status === "cancelled" ? "Cancelled" : OUTCOME_LABELS[status];
}

/** The caller's own feedback on one meeting (the only row they can read). */
export type MyFeedback = { useful: boolean | null; happened: boolean | null; note: string | null };

export type FeedbackRow = { meeting_id: string; useful: boolean | null; happened: boolean | null; note: string | null };

export function toMyFeedback(row: Pick<FeedbackRow, "useful" | "happened" | "note">): MyFeedback {
  return { useful: row.useful, happened: row.happened, note: row.note };
}

// ---- Form input (validated again on the server) ---------------------------------------------------------------

export const feedbackNoteSchema = z
  .string({ error: "Write the note as text." })
  .max(RAW_INPUT_LIMIT, { error: `Notes can be up to ${FEEDBACK_NOTE_MAX_LENGTH.toLocaleString("en-PH")} characters.` })
  .transform(normalizeNote)
  .refine((note) => note === null || charLength(note) <= FEEDBACK_NOTE_MAX_LENGTH, {
    error: `Notes can be up to ${FEEDBACK_NOTE_MAX_LENGTH.toLocaleString("en-PH")} characters.`,
  });

export const saveFeedbackInput = z.object({
  meetingId: z.uuid({ error: "We could not tell which meeting this is." }),
  useful: z
    .enum(["yes", "no"], { error: "Choose Useful or Not useful." })
    .transform((value) => value === "yes"),
  note: feedbackNoteSchema,
});

export const happenedInput = z.object({
  meetingId: z.uuid({ error: "We could not tell which meeting this is." }),
  happened: z.enum(["yes", "no"], { error: "Choose Yes or No." }).transform((value) => value === "yes"),
});

/** User-facing text for a failed save. Never passes database text through. */
export function feedbackErrorMessage(error: { code?: string | null } | null | undefined): string {
  switch (error?.code) {
    case "NW003":
      return "You can only give feedback on meetings you took part in.";
    case "NW004":
      return "This meeting was cancelled, so there is nothing to rate.";
    case "22023":
      return "Choose an answer first.";
    case "23514":
      return `Notes can be up to ${FEEDBACK_NOTE_MAX_LENGTH.toLocaleString("en-PH")} characters.`;
    default:
      return errorMessage(error); // NW018 reads "This meeting has not ended yet…"
  }
}

// ---- Organizer summary ---------------------------------------------------------------------------------------

export type OutcomeSummary = {
  ended: number;
  held: number;
  noShow: number;
  unmarked: number;
  ratings: number;
  /** Null while there are fewer than MIN_RATINGS_FOR_SPLIT ratings. */
  useful: number | null;
  notUseful: number | null;
};

export type OutcomeSummaryRow = {
  meetings_ended: number;
  meetings_held: number;
  meetings_no_show: number;
  meetings_unmarked: number;
  ratings: number;
  ratings_useful: number | null;
  ratings_not_useful: number | null;
};

export function toOutcomeSummary(row: OutcomeSummaryRow): OutcomeSummary {
  return {
    ended: row.meetings_ended,
    held: row.meetings_held,
    noShow: row.meetings_no_show,
    unmarked: row.meetings_unmarked,
    ratings: row.ratings,
    useful: row.ratings_useful,
    notUseful: row.ratings_not_useful,
  };
}

/** Parses the RPC answer (one row); throws on anything else so the page shows an error block. */
export function parseOutcomeSummary(data: unknown): OutcomeSummary {
  const row = Array.isArray(data) ? data[0] : null;
  const numbers = ["meetings_ended", "meetings_held", "meetings_no_show", "meetings_unmarked", "ratings"] as const;
  if (!row || typeof row !== "object") throw new Error("Unexpected outcome summary.");
  for (const key of numbers) if (typeof (row as Record<string, unknown>)[key] !== "number") throw new Error("Unexpected outcome summary.");
  return toOutcomeSummary(row as OutcomeSummaryRow);
}

/** Percentage of ratings that were useful (62.5), or null when the split is withheld or there are none. */
export function usefulPercent(summary: OutcomeSummary): number | null {
  if (summary.useful === null) return null;
  return percentWithOneDecimal(summary.useful, summary.ratings);
}
