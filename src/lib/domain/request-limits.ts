/**
 * Request limits (NET-06-5): what an organizer may set and how a refused request is explained.
 * Pure functions, no I/O. The database is the authority: networking.request_limits holds the values
 * and a trigger on meeting_requests enforces them (NW016 daily limit, NW017 pending limit), so these
 * rules only give clear feedback. A limit that is not set means "no limit".
 */
import { z } from "zod";

import { NETWORKING_ERRORS } from "./errors";

export const REQUEST_LIMIT_MIN = 1;
export const REQUEST_LIMIT_MAX = 100;

export type RequestLimits = {
  /** Requests one attendee may send per calendar day (event time zone); null = no limit. */
  maxRequestsPerDay: number | null;
  /** Requests one attendee may have waiting for an answer at once; null = no limit. */
  maxPendingRequests: number | null;
};

const idSchema = z.uuid("That link is not valid. Go back and try again.");

/** A blank box means "no limit"; otherwise a whole number from 1 to 100. */
function limitField(label: string) {
  return z
    .string()
    .trim()
    .transform((value, ctx) => {
      if (value === "") return null;
      if (!/^\d+$/.test(value)) {
        ctx.addIssue({ code: "custom", message: `${label}: enter a whole number, or leave it blank for no limit.` });
        return z.NEVER;
      }
      const number = Number(value);
      if (number < REQUEST_LIMIT_MIN || number > REQUEST_LIMIT_MAX) {
        ctx.addIssue({
          code: "custom",
          message: `${label}: enter a number from ${REQUEST_LIMIT_MIN} to ${REQUEST_LIMIT_MAX}, or leave it blank for no limit.`,
        });
        return z.NEVER;
      }
      return number;
    });
}

/** What the "Request limits" form posts. */
export const requestLimitsInput = z.object({
  eventId: idSchema,
  maxRequestsPerDay: limitField("Requests per day"),
  maxPendingRequests: limitField("Pending requests at once"),
});

export type RequestLimitsInput = z.infer<typeof requestLimitsInput>;

/** Row of networking.request_limits as the pages use it. No row, or a null column, is "no limit". */
export function toRequestLimits(
  row: { max_requests_per_day: number | null; max_pending_requests: number | null } | null | undefined,
): RequestLimits {
  return { maxRequestsPerDay: row?.max_requests_per_day ?? null, maxPendingRequests: row?.max_pending_requests ?? null };
}

export function hasRequestLimits(limits: RequestLimits): boolean {
  return limits.maxRequestsPerDay !== null || limits.maxPendingRequests !== null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One line for the form and the people it affects: "Up to 5 requests per day and 3 pending at once." */
export function describeLimits(limits: RequestLimits): string {
  const parts: string[] = [];
  if (limits.maxRequestsPerDay !== null) parts.push(`${plural(limits.maxRequestsPerDay, "request", "requests")} per day`);
  if (limits.maxPendingRequests !== null) parts.push(`${limits.maxPendingRequests} pending at once`);
  return parts.length === 0 ? "No limits: attendees can send as many requests as they like." : `Up to ${parts.join(" and ")} per attendee.`;
}

/**
 * Message for NW016 / NW017 that names the limit and its number when the limits are known; the fixed
 * text from errors.ts otherwise. Returns null for any other code.
 */
export function limitMessage(code: string | null | undefined, limits?: RequestLimits | null): string | null {
  if (code === "NW016") {
    return limits?.maxRequestsPerDay != null
      ? `You have reached the limit of ${plural(limits.maxRequestsPerDay, "request", "requests")} per day for this event. Try again tomorrow.`
      : NETWORKING_ERRORS.NW016;
  }
  if (code === "NW017") {
    return limits?.maxPendingRequests != null
      ? `You have reached the limit of ${plural(limits.maxPendingRequests, "pending request", "pending requests")} at once for this event. Wait for an answer or withdraw a request first.`
      : NETWORKING_ERRORS.NW017;
  }
  return null;
}
