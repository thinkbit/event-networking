"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireOrganizer } from "@/lib/auth/session";
import { parseDuplicateInput, type DuplicateFieldErrors } from "@/lib/domain/event-duplicate";
import { errorMessage } from "@/lib/domain/errors";
import { canEditEvents, eventSlug } from "@/lib/domain/events";
import { loadOrganizerEvent } from "@/lib/organizer/events";
import { createClient } from "@/lib/supabase/server";

export type DuplicateFormState = {
  errors?: DuplicateFieldErrors;
  error?: string;
  /** 403 when the caller may not duplicate this event; nothing was created. */
  status?: 403;
};

const NOT_ALLOWED = "Only owners and admins can duplicate events.";

/**
 * NET-01-5. Copies an event's set-up (settings, tags, groups, rules, locations, meeting windows)
 * into a new draft event on the dates entered, through networking.duplicate_event(), then opens the
 * copy. Owners and admins of the source event's org only; anyone else gets 403 and nothing is created.
 */
export async function duplicateEvent(_prev: DuplicateFormState, formData: FormData): Promise<DuplicateFormState> {
  await requireOrganizer();
  // Another org's event and an unknown id look the same (RLS hides it), so nothing leaks either way.
  const found = await loadOrganizerEvent(formData.get("eventId")?.toString() ?? "");
  if (!found) return { error: errorMessage({ code: "NW005" }), status: 403 };
  if (!canEditEvents(found.role)) return { error: NOT_ALLOWED, status: 403 };

  const parsed = parseDuplicateInput({
    name: formData.get("name")?.toString(),
    startsOn: formData.get("startsOn")?.toString(),
    endsOn: formData.get("endsOn")?.toString(),
  });
  if (!parsed.ok) return { errors: parsed.errors };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("duplicate_event", {
    source_event: found.event.id,
    new_name: parsed.data.name,
    new_slug: eventSlug(parsed.data.name),
    new_starts_on: parsed.data.startsOn,
    new_ends_on: parsed.data.endsOn,
  });
  if (error || !data) {
    if (error?.code === "NW003") return { error: NOT_ALLOWED, status: 403 };
    if (error?.code === "NW005") return { error: errorMessage(error), status: 403 };
    if (error?.code === "23514") return { error: "Some details are not valid. Check the dates and try again." };
    if (error?.code === "NW008") return { error: "The meeting windows could not be placed on these dates. Try other dates." };
    return { error: errorMessage(error) };
  }

  revalidatePath("/organize/events");
  const skipped = Number(data.windows_skipped) || 0;
  redirect(`/organize/events/${data.event_id}?duplicated=1${skipped > 0 ? `&skipped=${skipped}` : ""}`);
}
