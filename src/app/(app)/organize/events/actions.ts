"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireOrganizer } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import {
  canEditEvents,
  canTransitionEventStatus,
  eventSlug,
  isEventStatus,
  parseEventInput,
  type EventFieldErrors,
  type EventInput,
} from "@/lib/domain/events";
import { loadMyOrgs, loadOrganizerEvent } from "@/lib/organizer/events";
import { createClient } from "@/lib/supabase/server";

export type EventFormState = {
  ok?: boolean;
  /** Field-level messages from validation. */
  errors?: EventFieldErrors;
  /** Anything else (permissions, network). */
  error?: string;
  /** 403 when the caller may not do this (not an owner/admin of the org, or the event is not theirs). */
  status?: 403;
};

export type StatusFormState = { ok?: boolean; error?: string; status?: 403 };

const idSchema = z.uuid();
const NOT_ALLOWED = "Only owners and admins can create or edit events.";

function readEventForm(formData: FormData) {
  const text = (key: string) => formData.get(key)?.toString() ?? "";
  return parseEventInput({
    name: text("name"),
    startsOn: text("startsOn"),
    endsOn: text("endsOn"),
    timeZone: text("timeZone"),
    venue: text("venue"),
    description: text("description"),
  });
}

/** Maps a database error on an events write to form state (field messages where the DB names a field). */
function eventWriteError(error: { code?: string | null; message?: string | null }): EventFormState {
  if (error.code === "22023") return { errors: { timeZone: "Choose a valid time zone, for example Asia/Manila." } };
  if (error.code === "23514") {
    const message = error.message ?? "";
    if (message.includes("events_dates_order")) return { errors: { endsOn: "The end date cannot be before the start date." } };
    if (message.includes("events_name_length")) return { errors: { name: "Event name is required." } };
    return { error: "Some details are not valid. Check the form and try again." };
  }
  if (error.code === "42501") return { error: NOT_ALLOWED, status: 403 };
  return { error: errorMessage(error) };
}

function toRow(input: EventInput) {
  return {
    name: input.name,
    starts_on: input.startsOn,
    ends_on: input.endsOn,
    time_zone: input.timeZone,
    venue: input.venue,
    description: input.description,
  };
}

/** Creates a draft event in one of the caller's organizations (owner/admin only), then opens its page. */
export async function createEvent(_prev: EventFormState, formData: FormData): Promise<EventFormState> {
  await requireOrganizer();
  const orgs = await loadMyOrgs();
  const orgId = idSchema.safeParse(formData.get("orgId")?.toString());
  const org = orgId.success ? orgs.find((o) => o.orgId === orgId.data) : undefined;
  if (!org || !canEditEvents(org.role)) return { error: NOT_ALLOWED, status: 403 };

  const parsed = readEventForm(formData);
  if (!parsed.ok) return { errors: parsed.errors };

  const supabase = await createClient();
  let createdId: string | null = null;
  // The slug must be unique per org: try the plain slug first, then with a short random suffix.
  for (let attempt = 0; attempt < 3 && !createdId; attempt++) {
    const slug = eventSlug(parsed.data.name, attempt === 0 ? undefined : crypto.randomUUID().slice(0, 6));
    const { data, error } = await supabase
      .from("events")
      .insert({ org_id: org.orgId, slug, ...toRow(parsed.data) })
      .select("id")
      .single();
    if (!error) {
      createdId = data.id;
    } else if (error.code !== "23505") {
      return eventWriteError(error);
    }
  }
  if (!createdId) return { error: errorMessage({ code: "23505" }) };

  revalidatePath("/organize/events");
  redirect(`/organize/events/${createdId}?created=1`);
}

/** Saves an event's details (owner/admin of its org). The status is changed separately. */
export async function updateEvent(_prev: EventFormState, formData: FormData): Promise<EventFormState> {
  await requireOrganizer();
  const found = await loadOrganizerEvent(formData.get("eventId")?.toString() ?? "");
  // Another org's event and an unknown id look the same (RLS hides it), so nothing leaks either way.
  if (!found) return { error: errorMessage({ code: "NW005" }), status: 403 };
  if (!canEditEvents(found.role)) return { error: NOT_ALLOWED, status: 403 };

  const parsed = readEventForm(formData);
  if (!parsed.ok) return { errors: parsed.errors };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .update(toRow(parsed.data))
    .eq("id", found.event.id)
    .select("id");
  if (error) return eventWriteError(error);
  if (!data || data.length === 0) return { error: NOT_ALLOWED, status: 403 };

  revalidatePath("/organize/events");
  revalidatePath(`/organize/events/${found.event.id}`);
  return { ok: true };
}

/** Moves an event draft -> open or open -> closed (owner/admin of its org). */
export async function changeEventStatus(_prev: StatusFormState, formData: FormData): Promise<StatusFormState> {
  await requireOrganizer();
  const found = await loadOrganizerEvent(formData.get("eventId")?.toString() ?? "");
  if (!found) return { error: errorMessage({ code: "NW005" }), status: 403 };
  if (!canEditEvents(found.role)) return { error: "Only owners and admins can change an event's status.", status: 403 };

  const to = formData.get("status")?.toString();
  const from = found.event.status;
  if (!isEventStatus(to) || !canTransitionEventStatus(from, to)) {
    // Only known status names are echoed back, never raw form input.
    const target = isEventStatus(to) ? to : "that status";
    return { error: `A ${from} event cannot move to ${target}. Events go from draft to open to closed.` };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .update({ status: to })
    .eq("id", found.event.id)
    .eq("status", from) // someone else changed it meanwhile -> 0 rows
    .select("id");
  if (error) {
    if (error.code === "NW004") return { error: "Events go from draft to open to closed. Refresh and try again." };
    return { error: errorMessage(error) };
  }
  if (!data || data.length === 0) return { error: "The event changed in the meantime. Refresh and try again." };

  revalidatePath("/organize/events");
  revalidatePath(`/organize/events/${found.event.id}`);
  return { ok: true };
}
