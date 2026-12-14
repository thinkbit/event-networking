"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { saveMyAnswers } from "@/app/(app)/onboarding/actions";
import { TagKindIcon } from "@/components/interests/tag-kind";
import { Button } from "@/components/ui/button";
import { ACTIONS } from "@/config/copy";
import {
  answerableQuestions,
  answerProblemMessage,
  checkAnswers,
  flattenAnswers,
  ONBOARDING_KIND_LABELS,
  toggleAnswer,
  type AnswerMap,
  type OnboardingQuestion,
} from "@/lib/domain/onboarding";

type OnboardingFormProps = {
  eventId: string;
  questions: OnboardingQuestion[];
  initial: AnswerMap;
  /** Tag names by id, to say which interest each answer gives. */
  tagNames: Record<string, string>;
  /** "onboarding": first visit, goes on to recommendations. "profile": stays on the profile. */
  mode: "onboarding" | "profile";
};

/**
 * The attendee's onboarding questions (NET-03-5): one fieldset per question, radio buttons for
 * single choice and check boxes for multiple choice. Required questions are checked here with the
 * same rules as the server (lib/domain/onboarding) and again by the database on save.
 */
export function OnboardingForm({ eventId, questions, initial, tagNames, mode }: OnboardingFormProps) {
  const visible = answerableQuestions(questions);
  const [answers, setAnswers] = useState<AnswerMap>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function pick(question: OnboardingQuestion, optionId: string) {
    setAnswers((current) => toggleAnswer(current, question, optionId));
    setErrors((current) => {
      const next = { ...current };
      delete next[question.id];
      return next;
    });
  }

  function clear(question: OnboardingQuestion) {
    setAnswers((current) => ({ ...current, [question.id]: [] }));
  }

  function save(event: React.FormEvent) {
    event.preventDefault();
    const problems = checkAnswers(visible, answers);
    if (problems.length > 0) {
      const next: Record<string, string> = {};
      for (const problem of problems) {
        if (!("questionId" in problem)) continue;
        const prompt = visible.find((q) => q.id === problem.questionId)?.prompt;
        next[problem.questionId] ??= answerProblemMessage(problem, prompt);
      }
      setErrors(next);
      const first = problems.find((p) => "questionId" in p);
      if (first && "questionId" in first) document.getElementById(`question-${first.questionId}-0`)?.focus();
      else toast.error(answerProblemMessage(problems[0]));
      return;
    }

    startTransition(async () => {
      try {
        const result = await saveMyAnswers({ eventId, optionIds: flattenAnswers(answers) });
        if (!result.ok) {
          toast.error(result.message);
          return;
        }
        toast.success(result.message);
        if (mode === "onboarding") router.push("/recommendations");
        else router.refresh();
      } catch {
        toast.error("Something went wrong. Please try again.");
      }
    });
  }

  return (
    <form onSubmit={save} noValidate className="space-y-6">
      {visible.map((question, index) => {
        const chosen = answers[question.id] ?? [];
        const error = errors[question.id];
        const hintId = `question-${question.id}-hint`;
        const errorId = `question-${question.id}-error`;
        const input = question.kind === "single" ? "radio" : "checkbox";
        return (
          <fieldset
            key={question.id}
            className="space-y-3"
            aria-describedby={[hintId, error ? errorId : null].filter(Boolean).join(" ")}
            aria-invalid={error ? true : undefined}
          >
            <legend className="text-base font-medium">
              <span className="sr-only">Question {index + 1}: </span>
              {question.prompt}{" "}
              <span className="text-sm font-normal text-muted-foreground">
                {question.required ? "(required)" : "(optional)"}
              </span>
            </legend>
            <p id={hintId} className="text-sm text-muted-foreground">
              {ONBOARDING_KIND_LABELS[question.kind].hint}
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {question.options.map((option, optionIndex) => {
                const tag = tagNames[option.tagId];
                return (
                  <label
                    key={option.id}
                    className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 has-[:checked]:border-brand has-[:checked]:bg-accent has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50"
                  >
                    <input
                      id={`question-${question.id}-${optionIndex}`}
                      type={input}
                      name={`question-${question.id}`}
                      value={option.id}
                      checked={chosen.includes(option.id)}
                      onChange={() => pick(question, option.id)}
                      className="mt-0.5 size-4 shrink-0 accent-(--brand)"
                    />
                    <span className="min-w-0 space-y-0.5">
                      <span className="block text-sm font-medium break-words">{option.label}</span>
                      {tag && tag !== option.label && (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                          <TagKindIcon kind="interest" className="size-3.5" />
                          <span>Adds the interest {tag}</span>
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
            {question.kind === "single" && !question.required && chosen.length > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => clear(question)}>
                Remove my answer
              </Button>
            )}
            {error && (
              <p id={errorId} role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </fieldset>
        );
      })}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending} className="min-h-11 sm:min-h-9">
          {pending ? ACTIONS.saving : mode === "onboarding" ? "Save and see recommendations" : "Save answers"}
        </Button>
        <p className="text-sm text-muted-foreground">Each answer adds an interest to your profile, used for matching.</p>
      </div>
    </form>
  );
}
