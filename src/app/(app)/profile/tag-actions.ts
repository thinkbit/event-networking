"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import { firstIssue, setMyTagsInput } from "@/lib/domain/tag-input";
import { checkTagSelection, selectionFromRows, tagPickMessage } from "@/lib/domain/tags";
import { createClient } from "@/lib/supabase/server";

export type SaveTagsResult = { ok: true; message: string } | { ok: false; message: string };

/**
 * Saves the caller's interests, offers and seeks for one event (NET-03). Validates with zod and the
 * shared tag rules for a clear message, then calls networking.set_my_tags(), which enforces the
 * same rules in the database (NW009/NW010/NW011) and only ever writes the caller's own row.
 */
export async function saveMyTags(input: {
  eventId: string;
  interest: string[];
  offer: string[];
  seek: string[];
}): Promise<SaveTagsResult> {
  await requireUser();
  const parsed = setMyTagsInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { eventId, interest, offer, seek } = parsed.data;

  const supabase = await createClient();
  const { data: attendeeId } = await supabase.rpc("my_attendee_id", { event: eventId });
  if (!attendeeId) return { ok: false, message: errorMessage({ code: "NW003" }) };

  const [{ data: tags }, { data: currentRows }] = await Promise.all([
    supabase.from("tags").select("id, name, archived_at").eq("event_id", eventId),
    supabase.from("attendee_tags").select("tag_id, kind").eq("attendee_id", attendeeId),
  ]);
  const problems = checkTagSelection(
    { interest, offer, seek },
    {
      tags: (tags ?? []).map((t) => ({ id: t.id, archived: t.archived_at !== null })),
      current: selectionFromRows(currentRows ?? []),
    },
  );
  if (problems.length > 0) {
    const problem = problems[0];
    const name = "tagId" in problem ? tags?.find((t) => t.id === problem.tagId)?.name : undefined;
    return { ok: false, message: tagPickMessage(problem, name) };
  }

  const { error } = await supabase.rpc("set_my_tags", {
    event: eventId,
    interest_ids: interest,
    offer_ids: offer,
    seek_ids: seek,
  });
  if (error) return { ok: false, message: errorMessage(error) };

  revalidatePath("/profile");
  revalidatePath("/directory");
  revalidatePath("/recommendations", "layout"); // recommendations and the saved list follow your tags
  return { ok: true, message: "Your tags are saved." };
}
