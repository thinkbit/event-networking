/**
 * Business error codes raised by the networking RPCs and triggers (SQLSTATE NW001-NW022).
 * supabase-js puts the SQLSTATE in `error.code`. Show `errorMessage(error)` to users; never show
 * raw database messages.
 */

export const NETWORKING_ERRORS = {
  NW001: "One of you already has a meeting (or is unavailable) in this time slot. Pick another slot.",
  NW002: "All meeting tables are taken in this time slot. Pick another slot.",
  NW003: "You are not allowed to do this.",
  NW004: "This request was already answered, cancelled or expired.",
  NW005: "We could not find that. Check the code or link and try again.",
  NW006: "This event is not open right now.",
  NW007: "This event is invite-only. Use the email address your invite was sent to.",
  NW008: "These slots overlap slots that already have bookings.",
  NW009: "This tag is archived and can no longer be picked.",
  NW010: "You can pick at most 10 tags of each kind. Remove one first.",
  NW011: "A tag can be something you offer or something you look for, not both.",
  NW012: "Too many join attempts. Wait 15 minutes, then check the code and try again.",
  NW013: "This report was already reviewed. Refresh the page to see its outcome.",
  NW014: "You are sending messages too quickly. Wait a minute, then try again.",
  NW015: "Too many wrong badge codes. Wait 15 minutes, then scan the badge again.",
  NW016: "You have reached the daily limit of meeting requests for this event. Try again tomorrow.",
  NW017: "You have reached the limit of pending requests for this event. Wait for an answer or withdraw a request first.",
  NW018: "This meeting has not ended yet. You can leave feedback once its time slot is over.",
  NW019: "This group still has people in it. Move them to another group (or to no group) first, then delete it.",
  NW020: "You have a meeting in this time slot. Cancel the meeting in your agenda first, then block the time.",
  NW021: "Pick only one answer for a single-choice question.",
  NW022: "Answer every required question before you save.",
} as const;

export type NetworkingErrorCode = keyof typeof NETWORKING_ERRORS;

const GENERIC = "Something went wrong. Please try again.";
const PERMISSION = NETWORKING_ERRORS.NW003;

export function isNetworkingErrorCode(code: unknown): code is NetworkingErrorCode {
  return typeof code === "string" && Object.hasOwn(NETWORKING_ERRORS, code);
}

/** User-facing message for a Supabase/PostgREST error (or anything with a `code`). */
export function errorMessage(error: { code?: string | null } | null | undefined): string {
  const code = error?.code;
  if (isNetworkingErrorCode(code)) return NETWORKING_ERRORS[code];
  // 42501 = RLS / privilege violation, 23505 = unique violation (e.g. a double-booking race).
  if (code === "42501") return PERMISSION;
  if (code === "23505") return "That was just taken by someone else. Refresh and try again.";
  return GENERIC;
}
