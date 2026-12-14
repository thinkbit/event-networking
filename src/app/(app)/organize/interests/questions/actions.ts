"use server";

import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/app/(app)/organize/interests/actions";
import { requireOrganizer } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import {
  addOptionInput,
  createQuestionInput,
  deleteOptionInput,
  deleteQuestionInput,
  MAX_OPTIONS_PER_QUESTION,
  MAX_QUESTIONS_PER_EVENT,
  moveQuestionInput,
  updateQuestionInput,
} from "@/lib/domain/onboarding";
import { firstIssue } from "@/lib/domain/tag-input";
import { moveInOrder, nextSortOrder } from "@/lib/domain/tags";
import { createClient } from "@/lib/supabase/server";

/**
 * Organizer actions for onboarding questions and their answer options (NET-03-5). Every action
 * checks the session, validates its input with zod, and leaves the access decision to RLS
 * (networking.can_manage_event): a write the caller may not make touches no row and answers
 * "You are not allowed to do this.".
 */

const PATH = "/organize/interests/questions";
const NOT_ALLOWED: ActionResult = { ok: false, message: errorMessage({ code: "NW003" }) };

function done(message?: string): ActionResult {
  revalidatePath(PATH);
  // Attendees see the questions on /onboarding and /profile, and recommendations wait for them.
  revalidatePath("/onboarding");
  revalidatePath("/profile");
  revalidatePath("/recommendations", "layout");
  return { ok: true, message };
}

export async function createQuestion(input: {
  eventId: string;
  prompt: string;
  kind: "single" | "multiple";
  required: boolean;
}): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = createQuestionInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { eventId, prompt, kind, required } = parsed.data;

  const supabase = await createClient();
  const { data: existing } = await supabase.from("onboarding_questions").select("id, sort_order").eq("event_id", eventId);
  if ((existing ?? []).length >= MAX_QUESTIONS_PER_EVENT) {
    return { ok: false, message: `An event can have at most ${MAX_QUESTIONS_PER_EVENT} questions.` };
  }

  const { error } = await supabase
    .from("onboarding_questions")
    .insert({ event_id: eventId, prompt, kind, required, sort_order: nextSortOrder(existing ?? []) });
  if (error) return { ok: false, message: errorMessage(error) };
  return done("Question added. Add its answers next.");
}

export async function updateQuestion(input: {
  id: string;
  prompt: string;
  kind: "single" | "multiple";
  required: boolean;
}): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = updateQuestionInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { id, prompt, kind, required } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("onboarding_questions")
    .update({ prompt, kind, required })
    .eq("id", id)
    .select("id");
  if (error) return { ok: false, message: errorMessage(error) };
  if (!data || data.length === 0) return NOT_ALLOWED;
  return done("Question saved.");
}

export async function moveQuestion(input: { id: string; direction: "up" | "down" }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = moveQuestionInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data: question } = await supabase
    .from("onboarding_questions")
    .select("event_id")
    .eq("id", parsed.data.id)
    .maybeSingle();
  if (!question) return NOT_ALLOWED;
  const { data: siblings } = await supabase
    .from("onboarding_questions")
    .select("id, prompt, sort_order")
    .eq("event_id", question.event_id);
  const items = (siblings ?? []).map((q) => ({ id: q.id, name: q.prompt, sort_order: q.sort_order }));

  for (const change of moveInOrder(items, parsed.data.id, parsed.data.direction)) {
    const { error } = await supabase.from("onboarding_questions").update({ sort_order: change.sort_order }).eq("id", change.id);
    if (error) return { ok: false, message: errorMessage(error) };
  }
  return done(`Question moved ${parsed.data.direction}.`);
}

/** Deletes a question with its options and answers (FK cascade). Interests already given stay. */
export async function deleteQuestion(input: { id: string }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = deleteQuestionInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase.from("onboarding_questions").delete().eq("id", parsed.data.id).select("id");
  if (error) return { ok: false, message: errorMessage(error) };
  if (!data || data.length === 0) return NOT_ALLOWED;
  return done("Question deleted.");
}

/** Adds an answer option that gives `tagId` as an interest. An empty label uses the tag's name. */
export async function addOption(input: { questionId: string; tagId: string; label?: string }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = addOptionInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { questionId, tagId } = parsed.data;

  const supabase = await createClient();
  const { data: question } = await supabase
    .from("onboarding_questions")
    .select("id, event_id")
    .eq("id", questionId)
    .maybeSingle();
  if (!question) return NOT_ALLOWED;

  const [{ data: tag }, { data: options }] = await Promise.all([
    supabase.from("tags").select("id, name, archived_at").eq("id", tagId).eq("event_id", question.event_id).maybeSingle(),
    supabase.from("onboarding_options").select("id, tag_id, sort_order").eq("question_id", questionId),
  ]);
  if (!tag) return { ok: false, message: "Pick one of this event's tags." };
  if (tag.archived_at) return { ok: false, message: errorMessage({ code: "NW009" }) };
  if ((options ?? []).some((o) => o.tag_id === tagId)) {
    return { ok: false, message: `This question already has an answer for "${tag.name}".` };
  }
  if ((options ?? []).length >= MAX_OPTIONS_PER_QUESTION) {
    return { ok: false, message: `A question can have at most ${MAX_OPTIONS_PER_QUESTION} answers.` };
  }

  const label = parsed.data.label || tag.name;
  const { error } = await supabase.from("onboarding_options").insert({
    event_id: question.event_id,
    question_id: questionId,
    tag_id: tagId,
    label,
    sort_order: nextSortOrder(options ?? []),
  });
  if (error) {
    if (error.code === "23505") return { ok: false, message: `This question already has an answer for "${tag.name}".` };
    return { ok: false, message: errorMessage(error) };
  }
  return done(`Answer "${label}" added.`);
}

/** Deletes an answer option; attendees who chose it lose the answer, but keep the interest it gave. */
export async function deleteOption(input: { id: string }): Promise<ActionResult> {
  await requireOrganizer();
  const parsed = deleteOptionInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase.from("onboarding_options").delete().eq("id", parsed.data.id).select("id");
  if (error) return { ok: false, message: errorMessage(error) };
  if (!data || data.length === 0) return NOT_ALLOWED;
  return done("Answer removed.");
}
