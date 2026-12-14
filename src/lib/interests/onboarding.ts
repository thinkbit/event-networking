import {
  answersFromRows,
  buildQuestions,
  onboardingPending,
  type AnswerMap,
  type OnboardingQuestion,
} from "@/lib/domain/onboarding";
import { createClient } from "@/lib/supabase/server";

/**
 * NET-03-5: an event's onboarding questions with their options, in display order.
 * RLS: organizers of the event and its joined attendees can read them.
 */
export async function loadOnboardingQuestions(eventId: string): Promise<{ questions: OnboardingQuestion[]; error: boolean }> {
  const supabase = await createClient();
  const [questions, options] = await Promise.all([
    supabase.from("onboarding_questions").select("id, prompt, kind, required, sort_order").eq("event_id", eventId),
    supabase.from("onboarding_options").select("id, question_id, tag_id, label, sort_order").eq("event_id", eventId),
  ]);
  if (questions.error || options.error) return { questions: [], error: true };
  return { questions: buildQuestions(questions.data ?? [], options.data ?? []), error: false };
}

export type MyOnboarding = {
  questions: OnboardingQuestion[];
  answers: AnswerMap;
  submitted: boolean;
  /** The questions must be answered before recommendations (see onboardingPending). */
  pending: boolean;
  error: boolean;
};

/** The questions plus the caller's own answers and whether they saved them (RLS: own rows only). */
export async function loadMyOnboarding(eventId: string, attendeeId: string): Promise<MyOnboarding> {
  const supabase = await createClient();
  const [{ questions, error }, answers, submission] = await Promise.all([
    loadOnboardingQuestions(eventId),
    supabase.from("onboarding_answers").select("question_id, option_id").eq("attendee_id", attendeeId),
    supabase.from("onboarding_submissions").select("attendee_id").eq("attendee_id", attendeeId).maybeSingle(),
  ]);
  if (error || answers.error || submission.error) {
    return { questions: [], answers: {}, submitted: false, pending: false, error: true };
  }
  const answerMap = answersFromRows(answers.data ?? []);
  const submitted = submission.data !== null;
  return {
    questions,
    answers: answerMap,
    submitted,
    pending: onboardingPending({ questions, answers: answerMap, submitted }),
    error: false,
  };
}

/** The caller's chosen option ids, sorted (a cheap signature of their answers). RLS: own rows only. */
export async function loadMyAnswerIds(attendeeId: string): Promise<string[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("onboarding_answers").select("option_id").eq("attendee_id", attendeeId);
  return (data ?? []).map((a) => a.option_id).sort();
}
