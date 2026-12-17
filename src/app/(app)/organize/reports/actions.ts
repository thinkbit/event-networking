"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireOrganizer } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import { parseStatusFilter, reviewInput } from "@/lib/domain/reports";
import { firstIssue } from "@/lib/domain/tag-input";
import { createClient } from "@/lib/supabase/server";

export type ReviewFormState = { error?: string };

/**
 * Marks one open report dismissed or actioned, optionally removing the reported attendee from the
 * event (only with "actioned"). review_attendee_report() checks that the caller manages the event
 * (NW005 otherwise), writes the audit log, and nothing is sent to anyone. On success the page is
 * reloaded with a status line; the redirect target is built here from validated values only.
 */
export async function reviewReport(_prev: ReviewFormState, formData: FormData): Promise<ReviewFormState> {
  await requireOrganizer();
  const parsed = reviewInput.safeParse({
    reportId: formData.get("reportId")?.toString() ?? "",
    status: formData.get("status")?.toString() ?? "",
    note: formData.get("note")?.toString() ?? "",
    removeAttendee: formData.get("removeAttendee") === "on",
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.rpc("review_attendee_report", {
    p_report: parsed.data.reportId,
    p_status: parsed.data.status,
    p_note: parsed.data.note,
    p_remove_attendee: parsed.data.removeAttendee,
  });
  if (error) return { error: errorMessage(error) };

  const eventId = z.guid().safeParse(formData.get("eventId")?.toString());
  const filter = parseStatusFilter(formData.get("filter")?.toString());
  const result = parsed.data.removeAttendee ? "removed" : parsed.data.status;

  revalidatePath("/organize/reports");
  revalidatePath("/organize/attendees");
  const params = new URLSearchParams();
  if (eventId.success) params.set("event", eventId.data);
  if (filter !== "open") params.set("status", filter);
  params.set("result", result);
  redirect(`/organize/reports?${params.toString()}`);
}
