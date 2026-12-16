"use server";

import { revalidatePath } from "next/cache";

import { requireOrganizer } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import {
  countWindowSlots,
  createLocationInput,
  firstIssue,
  isLocationNameTaken,
  locationActiveInput,
  locationErrorMessage,
  locationIdInput,
  locationReservationInput,
  meetingWindowInput,
  nextLocationSortOrder,
  renameLocationInput,
  SCHEDULE_ERRORS,
  windowErrorMessage,
  windowIdInput,
} from "@/lib/domain/schedule";
import { createClient } from "@/lib/supabase/server";

/**
 * Organizer actions for meeting windows and locations (NET-05). Every action validates its input
 * with zod; the database is the real guard (RLS via networking.can_manage_event, the
 * save_meeting_window() RPC and the meeting_windows triggers).
 */

export type ActionResult = { ok: true; message: string } | { ok: false; message: string };

const PATH = "/organize/schedule";
const NOT_ALLOWED: ActionResult = { ok: false, message: errorMessage({ code: "NW003" }) };

function done(message: string): ActionResult {
  revalidatePath(PATH);
  return { ok: true, message };
}

// -------------------------------------------------------------------------------------------
// Meeting windows
// -------------------------------------------------------------------------------------------

export async function saveWindow(input: {
  eventId: string;
  windowId?: string | null;
  day: string;
  startTime: string;
  endTime: string;
  slotMinutes: number | string;
  breaks?: { start: string; end: string }[];
}): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = meetingWindowInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { eventId, windowId, day, startTime, endTime, slotMinutes, breaks } = parsed.data;

  const supabase = await createClient();
  // One transaction: insert/update the window, then generate_slots() for it.
  const { error } = await supabase.rpc("save_meeting_window", {
    p_event_id: eventId,
    p_window_id: windowId ?? null,
    p_day: day,
    p_start_time: startTime,
    p_end_time: endTime,
    p_slot_minutes: slotMinutes,
    // NET-05-5: always sent, so removing the last break clears them (null would keep them).
    p_breaks: breaks.map((b) => ({ start: b.start, end: b.end })),
  });
  if (error) return { ok: false, message: windowErrorMessage(error) };

  const count = countWindowSlots(startTime, endTime, slotMinutes, breaks);
  const breakText = breaks.length === 0 ? "" : breaks.length === 1 ? " and 1 break" : ` and ${breaks.length} breaks`;
  return done(windowId ? `Window updated: ${count} slots${breakText}.` : `Window added: ${count} slots${breakText}.`);
}

export async function deleteWindow(input: { id: string }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = windowIdInput.safeParse(input);
  if (!parsed.success) return NOT_ALLOWED;

  const supabase = await createClient();
  const { data, error } = await supabase.from("meeting_windows").delete().eq("id", parsed.data.id).select("id");
  if (error) {
    // A slot with a request or meeting cannot be removed (FK) even if the trigger was bypassed.
    if (error.code === "23503") return { ok: false, message: SCHEDULE_ERRORS.windowLocked };
    return { ok: false, message: windowErrorMessage(error) };
  }
  if (!data || data.length === 0) return NOT_ALLOWED;
  return done("Window deleted with its slots.");
}

// -------------------------------------------------------------------------------------------
// Locations
// -------------------------------------------------------------------------------------------

export async function createLocation(input: {
  eventId: string;
  name: string;
  reservedGroupId?: string | null;
}): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = createLocationInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { eventId, name, reservedGroupId } = parsed.data;

  const supabase = await createClient();
  const { data: existing, error: readError } = await supabase
    .from("locations")
    .select("id, name, sort_order")
    .eq("event_id", eventId);
  if (readError) return { ok: false, message: errorMessage(readError) };
  if (isLocationNameTaken(name, existing ?? [])) return { ok: false, message: SCHEDULE_ERRORS.locationTaken };

  // The unique index (event_id, lower(name)) is the real guard against duplicates.
  // reserved_group_id: the composite FK (event_id, reserved_group_id) keeps the group in this event.
  const { error } = await supabase.from("locations").insert({
    event_id: eventId,
    name,
    sort_order: nextLocationSortOrder(existing ?? []),
    reserved_group_id: reservedGroupId ?? null,
  });
  if (error) {
    if (error.code === "23503") return { ok: false, message: SCHEDULE_ERRORS.groupNotFound };
    return { ok: false, message: locationErrorMessage(error) };
  }
  return done(`Location "${name}" added.`);
}

export async function renameLocation(input: { id: string; name: string }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = renameLocationInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("locations")
    .update({ name: parsed.data.name })
    .eq("id", parsed.data.id)
    .select("id");
  if (error) return { ok: false, message: locationErrorMessage(error) };
  if (!data || data.length === 0) return NOT_ALLOWED;
  return done("Location renamed.");
}

export async function setLocationActive(input: { id: string; active: boolean }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = locationActiveInput.safeParse(input);
  if (!parsed.success) return NOT_ALLOWED;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("locations")
    .update({ active: parsed.data.active })
    .eq("id", parsed.data.id)
    .select("id");
  if (error) return { ok: false, message: locationErrorMessage(error) };
  if (!data || data.length === 0) return NOT_ALLOWED;
  return done(
    parsed.data.active
      ? "Location activated: new meetings can be assigned to it."
      : "Location deactivated: no new meetings are assigned to it. Existing meetings stay.",
  );
}

/**
 * NET-05-5: reserves a location for an attendee group (e.g. sponsor booths), or opens it to every
 * meeting (groupId null). accept_meeting_request() and organizer_book_meeting() give a reserved
 * location only to meetings with someone in that group, and use it before unreserved ones.
 */
export async function setLocationReservation(input: { id: string; groupId: string | null }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = locationReservationInput.safeParse(input);
  if (!parsed.success) return NOT_ALLOWED;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("locations")
    .update({ reserved_group_id: parsed.data.groupId })
    .eq("id", parsed.data.id)
    .select("id");
  if (error) {
    // The composite FK refuses a group of another event (or one deleted meanwhile).
    if (error.code === "23503") return { ok: false, message: SCHEDULE_ERRORS.groupNotFound };
    return { ok: false, message: locationErrorMessage(error) };
  }
  if (!data || data.length === 0) return NOT_ALLOWED;
  return done(
    parsed.data.groupId
      ? "Location reserved: meetings with someone in that group use it first; other meetings never get it."
      : "Reservation removed: any meeting can be assigned to this location.",
  );
}

export async function deleteLocation(input: { id: string }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = locationIdInput.safeParse(input);
  if (!parsed.success) return NOT_ALLOWED;

  const supabase = await createClient();
  const { data, error } = await supabase.from("locations").delete().eq("id", parsed.data.id).select("id");
  if (error) return { ok: false, message: locationErrorMessage(error) };
  if (!data || data.length === 0) return NOT_ALLOWED;
  return done("Location deleted.");
}
