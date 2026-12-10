"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { loadMyAttendances } from "@/lib/attendee/attendance";
import { requireUser } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import { blockInput, reportInput } from "@/lib/domain/reports";
import { firstIssue } from "@/lib/domain/tag-input";
import { createClient } from "@/lib/supabase/server";

export type SafetyFormState = { ok?: boolean; error?: string };

/**
 * The signed-in user's own JOINED attendee id in the event named by the form. Never trusts the
 * posted attendee ids for "who is acting": the actor is always derived from the session.
 */
async function actorIn(eventId: string): Promise<string | null> {
  await requireUser();
  const mine = await loadMyAttendances();
  return mine.find((a) => a.event.id === eventId)?.attendeeId ?? null;
}

function text(formData: FormData, key: string): string {
  return formData.get(key)?.toString() ?? "";
}

/** Revalidates every screen that lists people or shows a block. */
function refresh() {
  revalidatePath("/directory");
  revalidatePath("/profile/blocked");
}

/**
 * Blocks another attendee: they disappear from each other's directory and recommendations, and
 * neither can request meetings or message the other (enforced by the database, not by this action).
 * The blocked person is never told.
 */
export async function blockPerson(_prev: SafetyFormState, formData: FormData): Promise<SafetyFormState> {
  const parsed = blockInput.safeParse({ eventId: text(formData, "eventId"), attendeeId: text(formData, "attendeeId") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const me = await actorIn(parsed.data.eventId);
  if (!me) return { error: errorMessage({ code: "NW003" }) };
  if (me === parsed.data.attendeeId) return { error: "You cannot block yourself." };

  const supabase = await createClient();
  const { error } = await supabase.from("attendee_blocks").insert({
    event_id: parsed.data.eventId,
    blocker_attendee_id: me,
    blocked_attendee_id: parsed.data.attendeeId,
  });
  // 23505: already blocked, which is the state the user asked for.
  if (error && error.code !== "23505") {
    return { error: error.code === "23503" ? errorMessage({ code: "NW005" }) : errorMessage(error) };
  }

  refresh();
  redirect("/profile/blocked?result=blocked");
}

/** Removes one of the caller's own blocks; the person reappears in the directory. */
export async function unblockPerson(_prev: SafetyFormState, formData: FormData): Promise<SafetyFormState> {
  const parsed = blockInput.safeParse({ eventId: text(formData, "eventId"), attendeeId: text(formData, "attendeeId") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const me = await actorIn(parsed.data.eventId);
  if (!me) return { error: errorMessage({ code: "NW003" }) };

  const supabase = await createClient();
  const { error } = await supabase
    .from("attendee_blocks")
    .delete()
    .eq("event_id", parsed.data.eventId)
    .eq("blocker_attendee_id", me)
    .eq("blocked_attendee_id", parsed.data.attendeeId);
  if (error) return { error: errorMessage(error) };

  refresh();
  redirect("/profile/blocked?result=unblocked");
}

/**
 * Reports a profile to the event's organizers with a reason and an optional note. The reported
 * person is not told (nothing is queued or written for them), and attendees cannot read reports.
 */
export async function reportPerson(_prev: SafetyFormState, formData: FormData): Promise<SafetyFormState> {
  const parsed = reportInput.safeParse({
    eventId: text(formData, "eventId"),
    attendeeId: text(formData, "attendeeId"),
    reason: text(formData, "reason"),
    note: text(formData, "note"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const me = await actorIn(parsed.data.eventId);
  if (!me) return { error: errorMessage({ code: "NW003" }) };
  if (me === parsed.data.attendeeId) return { error: "You cannot report yourself." };

  const supabase = await createClient();
  const { error } = await supabase.from("attendee_reports").insert({
    event_id: parsed.data.eventId,
    reporter_attendee_id: me,
    reported_attendee_id: parsed.data.attendeeId,
    reason: parsed.data.reason,
    details: parsed.data.note,
  });
  if (error) {
    if (error.code === "23505") {
      return { error: "You already reported this person. The organizers have not reviewed it yet." };
    }
    return { error: error.code === "23503" ? errorMessage({ code: "NW005" }) : errorMessage(error) };
  }
  return { ok: true };
}
