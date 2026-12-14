/**
 * NET-03-5 onboarding questions: pure rules, no I/O.
 *
 * Organizers add questions (single or multiple choice, required or optional) whose options each map
 * to one of the event's tags. An attendee's chosen options become their INTERESTS, so answers count
 * in matching like any other interest (`matchScore`, `networking._is_match`).
 *
 * The database is the real check (networking.set_my_onboarding_answers: NW005, NW020, NW021, NW010);
 * these helpers mirror it so the screens can explain a problem before saving.
 */

import { z } from "zod";

import { normalizeTagName, TAG_NAME_MAX } from "./tags";
import type { OnboardingQuestionKind } from "@/lib/supabase/types";

export const ONBOARDING_KINDS = ["single", "multiple"] as const satisfies readonly OnboardingQuestionKind[];
export const PROMPT_MAX = 200;
export const OPTION_LABEL_MAX = TAG_NAME_MAX;
/** Keeps a question answerable on a phone. */
export const MAX_OPTIONS_PER_QUESTION = 20;
export const MAX_QUESTIONS_PER_EVENT = 20;

export const ONBOARDING_KIND_LABELS: Record<OnboardingQuestionKind, { title: string; hint: string }> = {
  single: { title: "Single choice", hint: "Pick one." },
  multiple: { title: "Multiple choice", hint: "Pick all that apply." },
};

export type OnboardingOption = { id: string; label: string; tagId: string; sortOrder: number };
export type OnboardingQuestion = {
  id: string;
  prompt: string;
  kind: OnboardingQuestionKind;
  required: boolean;
  sortOrder: number;
  options: OnboardingOption[];
};

/** Chosen option ids per question id. */
export type AnswerMap = Record<string, string[]>;

export type AnswerProblem =
  | { code: "required"; questionId: string }
  | { code: "one_only"; questionId: string }
  | { code: "unknown_option"; optionId: string };

// ---------------------------------------------------------------------------------------------
// Building and reading
// ---------------------------------------------------------------------------------------------

type QuestionRow = { id: string; prompt: string; kind: OnboardingQuestionKind; required: boolean; sort_order: number };
type OptionRow = { id: string; question_id: string; tag_id: string; label: string; sort_order: number };

function byOrder<T extends { sortOrder: number }>(key: (item: T) => string) {
  return (a: T, b: T) => a.sortOrder - b.sortOrder || key(a).localeCompare(key(b));
}

/** Questions in display order, each with its options in display order. */
export function buildQuestions(questions: readonly QuestionRow[], options: readonly OptionRow[]): OnboardingQuestion[] {
  return questions
    .map((q) => ({
      id: q.id,
      prompt: q.prompt,
      kind: q.kind,
      required: q.required,
      sortOrder: q.sort_order,
      options: options
        .filter((o) => o.question_id === q.id)
        .map((o) => ({ id: o.id, label: o.label, tagId: o.tag_id, sortOrder: o.sort_order }))
        .sort(byOrder((o) => o.label)),
    }))
    .sort(byOrder((q) => q.prompt));
}

/** The attendee's answers (onboarding_answers rows) as option ids per question. */
export function answersFromRows(rows: readonly { question_id: string; option_id: string }[]): AnswerMap {
  const map: AnswerMap = {};
  for (const row of rows) (map[row.question_id] ??= []).push(row.option_id);
  return map;
}

/** Every chosen option id, once. */
export function flattenAnswers(answers: AnswerMap): string[] {
  return [...new Set(Object.values(answers).flat())];
}

/** Questions that can actually be answered (a question without options is skipped everywhere). */
export function answerableQuestions(questions: readonly OnboardingQuestion[]): OnboardingQuestion[] {
  return questions.filter((q) => q.options.length > 0);
}

// ---------------------------------------------------------------------------------------------
// Picking
// ---------------------------------------------------------------------------------------------

/** Picks or unpicks one option: single choice replaces the answer, multiple choice toggles it. */
export function toggleAnswer(answers: AnswerMap, question: OnboardingQuestion, optionId: string): AnswerMap {
  const current = answers[question.id] ?? [];
  let next: string[];
  if (question.kind === "single") {
    next = current.includes(optionId) && !question.required ? [] : [optionId];
  } else {
    next = current.includes(optionId) ? current.filter((id) => id !== optionId) : [...current, optionId];
  }
  return { ...answers, [question.id]: next };
}

// ---------------------------------------------------------------------------------------------
// Checks (mirror set_my_onboarding_answers)
// ---------------------------------------------------------------------------------------------

/**
 * Problems with a set of answers, in question order: an unknown option (NW005), two answers to a
 * single-choice question (NW020), a required question without an answer (NW021). A question without
 * options is never shown, so it is not counted here (see `questionsWithoutOptions`).
 */
export function checkAnswers(questions: readonly OnboardingQuestion[], answers: AnswerMap): AnswerProblem[] {
  const problems: AnswerProblem[] = [];
  const questionOf = new Map(questions.flatMap((q) => q.options.map((o) => [o.id, q.id] as const)));
  // Like the database, an option counts for its own question whatever key it was listed under.
  const chosen = new Map<string, number>();
  for (const optionId of flattenAnswers(answers)) {
    const questionId = questionOf.get(optionId);
    if (!questionId) problems.push({ code: "unknown_option", optionId });
    else chosen.set(questionId, (chosen.get(questionId) ?? 0) + 1);
  }
  for (const q of questions) {
    const count = chosen.get(q.id) ?? 0;
    if (q.kind === "single" && count > 1) problems.push({ code: "one_only", questionId: q.id });
    if (q.required && q.options.length > 0 && count === 0) problems.push({ code: "required", questionId: q.id });
  }
  return problems;
}

/** Questions that have no options yet: attendees never see them (organizer warning). */
export function questionsWithoutOptions(questions: readonly OnboardingQuestion[]): OnboardingQuestion[] {
  return questions.filter((q) => q.options.length === 0);
}

/** Ids of required questions that still need an answer. */
export function missingRequired(questions: readonly OnboardingQuestion[], answers: AnswerMap): string[] {
  return checkAnswers(questions, answers).flatMap((p) => (p.code === "required" ? [p.questionId] : []));
}

export function answerProblemMessage(problem: AnswerProblem, prompt?: string): string {
  const named = prompt ? `"${prompt}"` : "this question";
  switch (problem.code) {
    case "required":
      return `Answer ${named}. It is required.`;
    case "one_only":
      return `Pick only one answer for ${named}.`;
    case "unknown_option":
      return "One of the answers is no longer available. Refresh the page and try again.";
  }
}

/**
 * True when the attendee must see the questions before recommendations: the event has answerable
 * questions and the attendee has never saved them, or a required question has no answer (for
 * example one the organizer added later).
 */
export function onboardingPending(input: {
  questions: readonly OnboardingQuestion[];
  answers: AnswerMap;
  submitted: boolean;
}): boolean {
  const answerable = answerableQuestions(input.questions);
  if (answerable.length === 0) return false;
  if (!input.submitted) return true;
  return missingRequired(answerable, input.answers).length > 0;
}

// ---------------------------------------------------------------------------------------------
// Answers -> tags (mirror set_my_onboarding_answers)
// ---------------------------------------------------------------------------------------------

/** The tags the chosen options give, once each, in option order. Archived tags are left out. */
export function answersToTags(
  questions: readonly OnboardingQuestion[],
  optionIds: readonly string[],
  archivedTagIds: ReadonlySet<string> = new Set(),
): string[] {
  const chosen = new Set(optionIds);
  const tags: string[] = [];
  for (const q of questions) {
    for (const o of q.options) {
      if (chosen.has(o.id) && !archivedTagIds.has(o.tagId) && !tags.includes(o.tagId)) tags.push(o.tagId);
    }
  }
  return tags;
}

/**
 * How the attendee's interests change when their answers go from `before` to `after` (option ids):
 * tags of answers no longer given are removed unless a chosen option still gives them; tags of
 * chosen options are added unless the attendee already has them. Archived tags are never added.
 */
export function interestChanges(
  questions: readonly OnboardingQuestion[],
  before: readonly string[],
  after: readonly string[],
  currentInterests: readonly string[],
  archivedTagIds: ReadonlySet<string> = new Set(),
): { add: string[]; remove: string[] } {
  const oldTags = answersToTags(questions, before);
  const newTagsAll = answersToTags(questions, after);
  const newTags = answersToTags(questions, after, archivedTagIds);
  const current = new Set(currentInterests);
  const remove = oldTags.filter((t) => current.has(t) && !newTagsAll.includes(t));
  const add = newTags.filter((t) => !current.has(t));
  return { add, remove };
}

// ---------------------------------------------------------------------------------------------
// Server-side input (zod)
// ---------------------------------------------------------------------------------------------

const id = z.guid({ message: "Invalid id." });

export function normalizePrompt(text: string): string {
  return normalizeTagName(text);
}

const promptSchema = z
  .string({ message: "Enter the question." })
  .transform(normalizePrompt)
  .pipe(
    z
      .string()
      .min(1, { message: "Enter the question." })
      .max(PROMPT_MAX, { message: `Use at most ${PROMPT_MAX} characters.` }),
  );

const labelSchema = z
  .string()
  .transform(normalizeTagName)
  .pipe(z.string().max(OPTION_LABEL_MAX, { message: `Use at most ${OPTION_LABEL_MAX} characters.` }));

const kindSchema = z.enum(ONBOARDING_KINDS, { message: "Pick single or multiple choice." });

export const createQuestionInput = z.object({
  eventId: id,
  prompt: promptSchema,
  kind: kindSchema,
  required: z.boolean(),
});
export const updateQuestionInput = z.object({ id, prompt: promptSchema, kind: kindSchema, required: z.boolean() });
export const deleteQuestionInput = z.object({ id });
export const moveQuestionInput = z.object({ id, direction: z.enum(["up", "down"]) });
/** An empty label means "use the tag's name". */
export const addOptionInput = z.object({ questionId: id, tagId: id, label: labelSchema.default("") });
export const deleteOptionInput = z.object({ id });

export const saveAnswersInput = z.object({
  eventId: id,
  optionIds: z
    .array(id)
    .max(MAX_QUESTIONS_PER_EVENT * MAX_OPTIONS_PER_QUESTION, { message: "Too many answers." })
    .transform((ids) => [...new Set(ids)]),
});

export type SaveAnswersInput = z.infer<typeof saveAnswersInput>;
