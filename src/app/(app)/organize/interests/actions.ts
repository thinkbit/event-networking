"use server";

import { revalidatePath } from "next/cache";

import { requireOrganizer } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import {
  archiveTagInput,
  createCategoryInput,
  createTagInput,
  firstIssue,
  moveInput,
  renameCategoryInput,
  renameTagInput,
} from "@/lib/domain/tag-input";
import { isNameTaken, movedMessage, moveInOrder, nextSortOrder } from "@/lib/domain/tags";
import { createClient } from "@/lib/supabase/server";

/**
 * Organizer actions for tag categories and tags (NET-03). Every action validates its input with
 * zod; RLS (networking.can_manage_event) decides whether the caller may change the event.
 */

export type ActionResult = { ok: true; message?: string } | { ok: false; message: string };

const PATH = "/organize/interests";
const NOT_ALLOWED: ActionResult = { ok: false, message: errorMessage({ code: "NW003" }) };

function dbError(error: { code?: string | null }, what: "category" | "tag", name?: string): ActionResult {
  if (error.code === "23505") {
    return {
      ok: false,
      message: `A ${what} named "${name ?? ""}" already exists in this event. Pick another name.`,
    };
  }
  return { ok: false, message: errorMessage(error) };
}

function done(message?: string): ActionResult {
  revalidatePath(PATH);
  return { ok: true, message };
}

export async function createCategory(input: { eventId: string; name: string }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = createCategoryInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { eventId, name } = parsed.data;

  const supabase = await createClient();
  const { data: existing } = await supabase.from("tag_categories").select("id, name, sort_order").eq("event_id", eventId);
  if (existing && isNameTaken(name, existing)) return dbError({ code: "23505" }, "category", name);

  const { error } = await supabase
    .from("tag_categories")
    .insert({ event_id: eventId, name, sort_order: nextSortOrder(existing ?? []) });
  if (error) return dbError(error, "category", name);
  return done(`Category "${name}" added.`);
}

export async function renameCategory(input: { id: string; name: string }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = renameCategoryInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { id, name } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.from("tag_categories").update({ name }).eq("id", id).select("id");
  if (error) return dbError(error, "category", name);
  if (!data || data.length === 0) return NOT_ALLOWED;
  return done("Category renamed.");
}

export async function moveCategory(input: { id: string; direction: "up" | "down" }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = moveInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data: category } = await supabase.from("tag_categories").select("event_id").eq("id", parsed.data.id).maybeSingle();
  if (!category) return NOT_ALLOWED;
  const { data: siblings } = await supabase
    .from("tag_categories")
    .select("id, name, sort_order")
    .eq("event_id", category.event_id);

  for (const change of moveInOrder(siblings ?? [], parsed.data.id, parsed.data.direction)) {
    const { error } = await supabase.from("tag_categories").update({ sort_order: change.sort_order }).eq("id", change.id);
    if (error) return { ok: false, message: errorMessage(error) };
  }
  return done(movedMessage(siblings, parsed.data.id, parsed.data.direction));
}

export async function createTag(input: { eventId: string; categoryId: string; name: string }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = createTagInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { eventId, categoryId, name } = parsed.data;

  const supabase = await createClient();
  const { data: existing } = await supabase.from("tags").select("id, name, category_id, sort_order").eq("event_id", eventId);
  if (existing && isNameTaken(name, existing)) return dbError({ code: "23505" }, "tag", name);

  const inCategory = (existing ?? []).filter((t) => t.category_id === categoryId);
  // The composite FK (event_id, category_id) rejects a category of another event.
  const { error } = await supabase
    .from("tags")
    .insert({ event_id: eventId, category_id: categoryId, name, sort_order: nextSortOrder(inCategory) });
  if (error) return dbError(error, "tag", name);
  return done(`Tag "${name}" added.`);
}

export async function renameTag(input: { id: string; name: string }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = renameTagInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { id, name } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.from("tags").update({ name }).eq("id", id).select("id");
  if (error) return dbError(error, "tag", name);
  if (!data || data.length === 0) return NOT_ALLOWED;
  return done("Tag renamed.");
}

export async function moveTag(input: { id: string; direction: "up" | "down" }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = moveInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data: tag } = await supabase.from("tags").select("category_id").eq("id", parsed.data.id).maybeSingle();
  if (!tag) return NOT_ALLOWED;
  const { data: siblings } = await supabase.from("tags").select("id, name, sort_order").eq("category_id", tag.category_id);

  for (const change of moveInOrder(siblings ?? [], parsed.data.id, parsed.data.direction)) {
    const { error } = await supabase.from("tags").update({ sort_order: change.sort_order }).eq("id", change.id);
    if (error) return { ok: false, message: errorMessage(error) };
  }
  return done(movedMessage(siblings, parsed.data.id, parsed.data.direction));
}

export async function setTagArchived(input: { id: string; archived: boolean }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = archiveTagInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { id, archived } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tags")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", id)
    .select("id");
  if (error) return { ok: false, message: errorMessage(error) };
  if (!data || data.length === 0) return NOT_ALLOWED;
  return done(archived ? "Tag archived. It stays on existing profiles." : "Tag restored.");
}
