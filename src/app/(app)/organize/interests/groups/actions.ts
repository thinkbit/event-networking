"use server";

import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/app/(app)/organize/interests/actions";
import { requireOrganizer } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import {
  createGroupInput,
  deleteGroupInput,
  moveGroupInput,
  renameGroupInput,
  setAttendeeGroupInput,
  setGroupRuleInput,
} from "@/lib/domain/groups";
import { firstIssue } from "@/lib/domain/tag-input";
import { isNameTaken, movedMessage, moveInOrder, nextSortOrder } from "@/lib/domain/tags";
import { createClient } from "@/lib/supabase/server";

/**
 * Organizer actions for attendee groups, group rules and group assignments (NET-03-2). Every
 * action checks the session and validates its input with zod. Groups and rules are event setup:
 * only owners and admins of the event's organization may change them (bug #90; RLS
 * networking.can_configure_event, checked here too so staff get a clear answer and nothing is
 * written). Any org role may put attendees in a group (RLS can_manage_event). Rules are read live
 * by the database, so a change applies to the next meeting request at once; pending requests are
 * never touched here.
 */

const PATH = "/organize/interests/groups";
const NOT_ALLOWED: ActionResult = { ok: false, message: errorMessage({ code: "NW003" }) };
const SETUP_NOT_ALLOWED: ActionResult = { ok: false, message: "Only owners and admins can change groups and rules." };

type Client = Awaited<ReturnType<typeof createClient>>;

/** Null when the caller is owner/admin of the event's organization, else the answer to return. */
async function denySetup(supabase: Client, eventId: string): Promise<ActionResult | null> {
  const { data, error } = await supabase.rpc("can_configure_event", { event: eventId });
  if (error) return { ok: false, message: errorMessage(error) };
  return data === true ? null : SETUP_NOT_ALLOWED;
}

function nameTaken(name: string): ActionResult {
  return { ok: false, message: `A group named "${name}" already exists in this event. Pick another name.` };
}

function done(message?: string): ActionResult {
  revalidatePath(PATH);
  // People pages read the rules on every visit; refresh any cached render too.
  revalidatePath("/directory", "layout");
  revalidatePath("/recommendations", "layout");
  return { ok: true, message };
}

export async function createGroup(input: { eventId: string; name: string }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = createGroupInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { eventId, name } = parsed.data;

  const supabase = await createClient();
  const denied = await denySetup(supabase, eventId);
  if (denied) return denied;
  const { data: existing } = await supabase.from("attendee_groups").select("id, name, sort_order").eq("event_id", eventId);
  if (existing && isNameTaken(name, existing)) return nameTaken(name);

  const { error } = await supabase
    .from("attendee_groups")
    .insert({ event_id: eventId, name, sort_order: nextSortOrder(existing ?? []) });
  if (error) return error.code === "23505" ? nameTaken(name) : { ok: false, message: errorMessage(error) };
  return done(`Group "${name}" added.`);
}

export async function renameGroup(input: { id: string; name: string }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = renameGroupInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { id, name } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.from("attendee_groups").update({ name }).eq("id", id).select("id");
  if (error) return error.code === "23505" ? nameTaken(name) : { ok: false, message: errorMessage(error) };
  if (!data || data.length === 0) return NOT_ALLOWED;
  return done("Group renamed.");
}

export async function moveGroup(input: { id: string; direction: "up" | "down" }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = moveGroupInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data: group } = await supabase.from("attendee_groups").select("event_id").eq("id", parsed.data.id).maybeSingle();
  if (!group) return NOT_ALLOWED;
  const denied = await denySetup(supabase, group.event_id);
  if (denied) return denied;
  const { data: siblings } = await supabase
    .from("attendee_groups")
    .select("id, name, sort_order")
    .eq("event_id", group.event_id);

  for (const change of moveInOrder(siblings ?? [], parsed.data.id, parsed.data.direction)) {
    const { error } = await supabase.from("attendee_groups").update({ sort_order: change.sort_order }).eq("id", change.id);
    if (error) return { ok: false, message: errorMessage(error) };
  }
  return done(movedMessage(siblings, parsed.data.id, parsed.data.direction));
}

/**
 * Deletes a group. Its rules go with it (FK cascade). A group that still has invited or joined
 * attendees is refused by the database (trigger attendee_groups_block_delete, NW019): moving them
 * first is the organizer's call, so nobody silently loses the right to send or receive requests.
 */
export async function deleteGroup(input: { id: string }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = deleteGroupInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase.from("attendee_groups").delete().eq("id", parsed.data.id).select("id");
  if (error) return { ok: false, message: errorMessage(error) };
  if (!data || data.length === 0) return NOT_ALLOWED;
  return done("Group deleted.");
}

/** Ticks (allowed) or unticks one cell of the grid: may `fromGroupId` request meetings with `toGroupId`. */
export async function setGroupRule(input: {
  eventId: string;
  fromGroupId: string;
  toGroupId: string;
  allowed: boolean;
}): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = setGroupRuleInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { eventId, fromGroupId, toGroupId, allowed } = parsed.data;

  const supabase = await createClient();
  // Owners and admins only (bug #90): staff could untick a rule and it was saved.
  const denied = await denySetup(supabase, eventId);
  if (denied) return denied;

  if (allowed) {
    // The composite foreign keys reject a group of another event; a repeated tick is a no-op.
    const { error } = await supabase
      .from("group_rules")
      .insert({ event_id: eventId, from_group_id: fromGroupId, to_group_id: toGroupId });
    if (error && error.code !== "23505") {
      if (error.code === "23503") return { ok: false, message: "That group no longer exists. Refresh the page." };
      return { ok: false, message: errorMessage(error) };
    }
  } else {
    const { error } = await supabase
      .from("group_rules")
      .delete()
      .eq("event_id", eventId)
      .eq("from_group_id", fromGroupId)
      .eq("to_group_id", toGroupId);
    if (error) return { ok: false, message: errorMessage(error) };
  }
  return done("Rule saved. It applies to new requests now; pending requests stay.");
}

/** Puts one attendee in a group (replacing their old one: one group each) or takes them out (null). */
export async function setAttendeeGroup(input: {
  eventId: string;
  attendeeId: string;
  groupId: string | null;
}): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = setAttendeeGroupInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { eventId, attendeeId, groupId } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("attendees")
    .update({ group_id: groupId })
    .eq("id", attendeeId)
    .eq("event_id", eventId)
    .select("id, name");
  if (error) {
    if (error.code === "23503") return { ok: false, message: "That group no longer exists. Refresh the page." };
    return { ok: false, message: errorMessage(error) };
  }
  if (!data || data.length === 0) return NOT_ALLOWED;
  const who = data[0].name;
  return done(groupId ? `${who} moved to the new group.` : `${who} now has no group.`);
}
