"use server";

import { revalidatePath } from "next/cache";

import { requireOrganizer } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import { requestLimitsInput } from "@/lib/domain/request-limits";
import { createClient } from "@/lib/supabase/server";

/**
 * Saves the request limits of an event (NET-06-5). The action checks the session, validates its
 * input with zod (safeParse: a ZodError would repeat the rejected value) and writes through RLS,
 * which lets only OWNERS and ADMINS of the event's organization write: staff get the standard "not
 * allowed" answer. The database trigger on meeting_requests enforces the numbers; saving changes
 * what the next request is checked against.
 */

export type LimitsResult = { ok: true; message: string } | { ok: false; message: string };

const NOT_ALLOWED: LimitsResult = { ok: false, message: "Only owners and admins can change the request limits." };

/** Both fields are the raw text of the form: blank means no limit. */
export async function saveRequestLimits(input: {
  eventId: string;
  maxRequestsPerDay: string;
  maxPendingRequests: string;
}): Promise<LimitsResult> {
  await requireOrganizer();
  const parsed = requestLimitsInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "That request was not valid. Refresh the page and try again." };
  const { eventId, maxRequestsPerDay, maxPendingRequests } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("request_limits")
    .upsert(
      { event_id: eventId, max_requests_per_day: maxRequestsPerDay, max_pending_requests: maxPendingRequests },
      { onConflict: "event_id" },
    )
    .select("event_id");
  if (error) return error.code === "42501" ? NOT_ALLOWED : { ok: false, message: errorMessage(error) };
  if (!data || data.length === 0) return NOT_ALLOWED;

  revalidatePath("/organize/meetings/limits");
  const none = maxRequestsPerDay === null && maxPendingRequests === null;
  return {
    ok: true,
    message: none ? "Limits removed. Attendees can send as many requests as they like." : "Limits saved. They apply to the next request.",
  };
}
