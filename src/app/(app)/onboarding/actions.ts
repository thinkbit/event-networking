"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/session";
import { errorMessage } from "@/lib/domain/errors";
import { answerProblemMessage, answersFromRows, checkAnswers, saveAnswersInput } from "@/lib/domain/onboarding";
import { firstIssue } from "@/lib/domain/tag-input";
import { loadOnboardingQuestions } from "@/lib/interests/onboarding";
import { createClient } from "@/lib/supabase/server";

export type SaveAnswersResult = { ok: true; message: string } | { ok: false; message: string };

/**
 * Saves the caller's answers to the event's onboarding questions (NET-03-5). Validates with zod and
 * the shared rules for a clear message naming the question, then calls
 * networking.set_my_onboarding_answers(), which repeats every check (NW005, NW020, NW021), only
 * writes the caller's own rows, and turns the answers' tags into interests (NW010 past 10).
 */
export async function saveMyAnswers(input: { eventId: string; optionIds: string[] }): Promise<SaveAnswersResult> {
  await requireUser();
  const parsed = saveAnswersInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { eventId, optionIds } = parsed.data;

  const supabase = await createClient();
  const { data: attendeeId } = await supabase.rpc("my_attendee_id", { event: eventId });
  if (!attendeeId) return { ok: false, message: errorMessage({ code: "NW003" }) };

  const { questions, error: loadError } = await loadOnboardingQuestions(eventId);
  if (loadError) return { ok: false, message: errorMessage(null) };

  // Keyed by question so the message can name it; the option's own question is what counts.
  const questionOf = new Map(questions.flatMap((q) => q.options.map((o) => [o.id, q.id] as const)));
  const answers = answersFromRows(optionIds.map((id) => ({ question_id: questionOf.get(id) ?? "", option_id: id })));
  const problem = checkAnswers(questions, answers)[0];
  if (problem) {
    const prompt = "questionId" in problem ? questions.find((q) => q.id === problem.questionId)?.prompt : undefined;
    return { ok: false, message: answerProblemMessage(problem, prompt) };
  }

  const { error } = await supabase.rpc("set_my_onboarding_answers", { event: eventId, option_ids: optionIds });
  if (error) {
    if (error.code === "NW010") {
      return {
        ok: false,
        message: "These answers would give you more than 10 interests. Remove an interest on your profile, or pick fewer answers.",
      };
    }
    return { ok: false, message: errorMessage(error) };
  }

  revalidatePath("/onboarding");
  revalidatePath("/profile");
  revalidatePath("/directory");
  revalidatePath("/recommendations", "layout"); // the new interests count in matching at once
  return { ok: true, message: "Your answers are saved. Matching uses them as interests." };
}
