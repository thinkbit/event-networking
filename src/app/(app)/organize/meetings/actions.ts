"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireOrganizer } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import { MEETING_OUTCOMES } from "@/lib/domain/meetings";
import { createClient } from "@/lib/supabase/server";

export type OutcomeState = { ok: boolean; message: string } | null;

const outcomeSchema = z.object({
  meetingId: z.uuid(),
  status: z.enum(MEETING_OUTCOMES),
});

const OUTCOME_WORDS = { held: "held", no_show: "a no-show" } as const;

/**
 * Marks a meeting held or no-show (any org role). Validated with zod; networking.mark_meeting_outcome
 * re-checks that the caller manages the meeting's event, refuses cancelled meetings and logs an
 * audit row. The dashboard and the meetings table read the same table, so revalidating both pages
 * is all that is needed for them to update.
 */
export async function markMeetingOutcome(_previous: OutcomeState, formData: FormData): Promise<OutcomeState> {
  await requireOrganizer();

  const parsed = outcomeSchema.safeParse({
    meetingId: formData.get("meetingId"),
    status: formData.get("status"),
  });
  if (!parsed.success) return { ok: false, message: "That meeting or outcome is not valid." };

  // The role was checked above (a redirect must not be caught). From here a thrown error (network,
  // cookies) becomes a fixed message, never the error text.
  let error: { code?: string | null } | null;
  try {
    const supabase = await createClient();
    ({ error } = await supabase.rpc("mark_meeting_outcome", {
      p_meeting: parsed.data.meetingId,
      p_status: parsed.data.status,
    }));
  } catch {
    return { ok: false, message: errorMessage(null) };
  }
  if (error) {
    if (error.code === "NW004") return { ok: false, message: "This meeting was cancelled, so it cannot be marked." };
    return { ok: false, message: errorMessage(error) };
  }

  revalidatePath("/organize/meetings");
  revalidatePath("/organize");
  return { ok: true, message: `Marked as ${OUTCOME_WORDS[parsed.data.status]}.` };
}
