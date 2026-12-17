import { describe, expect, it } from "vitest";

import {
  addOptionInput,
  answerProblemMessage,
  answersFromRows,
  answersToTags,
  buildQuestions,
  checkAnswers,
  createQuestionInput,
  flattenAnswers,
  interestChanges,
  missingRequired,
  onboardingPending,
  questionsWithoutOptions,
  saveAnswersInput,
  toggleAnswer,
  type OnboardingQuestion,
} from "./onboarding";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const FINTECH = "d1000000-0000-4000-8000-000000000001";
const AGRITECH = "d1000000-0000-4000-8000-000000000002";
const AI = "d1000000-0000-4000-8000-000000000011";
const PAYMENTS = "d1000000-0000-4000-8000-000000000013";

// Same shape as supabase/tests/onboarding_questions.test.sql.
const Q1: OnboardingQuestion = {
  id: "q1",
  prompt: "What brings you here?",
  kind: "single",
  required: true,
  sortOrder: 1,
  options: [
    { id: "o1", label: "Payments for retail", tagId: FINTECH, sortOrder: 1 },
    { id: "o2", label: "Farming", tagId: AGRITECH, sortOrder: 2 },
  ],
};
const Q2: OnboardingQuestion = {
  id: "q2",
  prompt: "Which topics?",
  kind: "multiple",
  required: false,
  sortOrder: 2,
  options: [
    { id: "o3", label: "AI", tagId: AI, sortOrder: 1 },
    { id: "o4", label: "Payments", tagId: PAYMENTS, sortOrder: 2 },
    { id: "o5", label: "Fintech", tagId: FINTECH, sortOrder: 3 },
  ],
};
const QUESTIONS = [Q1, Q2];

describe("buildQuestions", () => {
  it("orders questions and options and maps the columns", () => {
    const built = buildQuestions(
      [
        { id: "b", prompt: "Second", kind: "multiple", required: false, sort_order: 2 },
        { id: "a", prompt: "First", kind: "single", required: true, sort_order: 1 },
      ],
      [
        { id: "x2", question_id: "a", tag_id: AGRITECH, label: "Farming", sort_order: 2 },
        { id: "x1", question_id: "a", tag_id: FINTECH, label: "Payments", sort_order: 1 },
      ],
    );
    expect(built.map((q) => q.id)).toEqual(["a", "b"]);
    expect(built[0].options.map((o) => [o.id, o.tagId])).toEqual([
      ["x1", FINTECH],
      ["x2", AGRITECH],
    ]);
    expect(built[1].options).toEqual([]);
  });
});

describe("answers", () => {
  it("reads rows into option ids per question and flattens them once", () => {
    const answers = answersFromRows([
      { question_id: "q1", option_id: "o1" },
      { question_id: "q2", option_id: "o3" },
      { question_id: "q2", option_id: "o4" },
    ]);
    expect(answers).toEqual({ q1: ["o1"], q2: ["o3", "o4"] });
    expect(flattenAnswers({ ...answers, q3: ["o1"] })).toEqual(["o1", "o3", "o4"]);
  });

  it("single choice replaces the answer; multiple choice toggles", () => {
    let answers = toggleAnswer({}, Q1, "o1");
    answers = toggleAnswer(answers, Q1, "o2");
    expect(answers.q1).toEqual(["o2"]);
    expect(toggleAnswer(answers, Q1, "o2").q1).toEqual(["o2"]); // required single cannot be emptied
    expect(toggleAnswer({ q1: ["o2"] }, { ...Q1, required: false }, "o2").q1).toEqual([]);

    answers = toggleAnswer(answers, Q2, "o3");
    answers = toggleAnswer(answers, Q2, "o4");
    expect(answers.q2).toEqual(["o3", "o4"]);
    expect(toggleAnswer(answers, Q2, "o3").q2).toEqual(["o4"]);
  });
});

describe("mapping answers to tags", () => {
  it("gives each chosen option's tag once, in question and option order", () => {
    expect(answersToTags(QUESTIONS, ["o4", "o1", "o5"])).toEqual([FINTECH, PAYMENTS]);
    expect(answersToTags(QUESTIONS, [])).toEqual([]);
    expect(answersToTags(QUESTIONS, ["unknown"])).toEqual([]);
  });

  it("leaves out archived tags", () => {
    expect(answersToTags(QUESTIONS, ["o1", "o3"], new Set([AI]))).toEqual([FINTECH]);
  });

  it("adds the tags of new answers as interests and keeps the ones the attendee has", () => {
    expect(interestChanges(QUESTIONS, [], ["o1", "o3"], ["d1000000-0000-4000-8000-000000000005"])).toEqual({
      add: [FINTECH, AI],
      remove: [],
    });
    expect(interestChanges(QUESTIONS, [], ["o1"], [FINTECH])).toEqual({ add: [], remove: [] });
  });

  it("removes tags of answers no longer given, unless another chosen answer still gives them", () => {
    // Before: Fintech (o1) + AI (o3). After: Agritech (o2) + Payments (o4) + Fintech (o5).
    expect(interestChanges(QUESTIONS, ["o1", "o3"], ["o2", "o4", "o5"], [FINTECH, AI])).toEqual({
      add: [AGRITECH, PAYMENTS],
      remove: [AI],
    });
  });

  it("does not add archived tags, but still removes them when the answer goes", () => {
    expect(interestChanges(QUESTIONS, ["o1", "o3"], ["o1"], [FINTECH, AI], new Set([AI]))).toEqual({
      add: [],
      remove: [AI],
    });
    expect(interestChanges(QUESTIONS, ["o1"], ["o1", "o3"], [FINTECH], new Set([AI]))).toEqual({ add: [], remove: [] });
  });
});

describe("required-question checks", () => {
  it("accepts a complete set of answers", () => {
    expect(checkAnswers(QUESTIONS, { q1: ["o1"] })).toEqual([]);
    expect(checkAnswers(QUESTIONS, { q1: ["o2"], q2: ["o3", "o4", "o5"] })).toEqual([]);
  });

  it("flags a required question without an answer (NW022)", () => {
    expect(checkAnswers(QUESTIONS, {})).toEqual([{ code: "required", questionId: "q1" }]);
    expect(checkAnswers(QUESTIONS, { q1: [], q2: ["o3"] })).toEqual([{ code: "required", questionId: "q1" }]);
    expect(missingRequired(QUESTIONS, { q2: ["o3"] })).toEqual(["q1"]);
  });

  it("optional questions may stay empty", () => {
    expect(missingRequired(QUESTIONS, { q1: ["o1"] })).toEqual([]);
  });

  it("flags two answers to a single-choice question (NW021)", () => {
    expect(checkAnswers(QUESTIONS, { q1: ["o1", "o2"] })).toEqual([{ code: "one_only", questionId: "q1" }]);
  });

  it("counts an option for its own question, whatever key it was sent under (like the database)", () => {
    expect(checkAnswers(QUESTIONS, { q2: ["o1"] })).toEqual([]);
    expect(checkAnswers(QUESTIONS, { q1: ["o1"], q2: ["o2"] })).toEqual([{ code: "one_only", questionId: "q1" }]);
  });

  it("flags an unknown option (NW005)", () => {
    expect(checkAnswers(QUESTIONS, { q1: ["o1", "gone"] })).toEqual([{ code: "unknown_option", optionId: "gone" }]);
  });

  it("does not require a question that has no options yet", () => {
    const empty: OnboardingQuestion = { ...Q1, id: "q3", options: [] };
    expect(checkAnswers([...QUESTIONS, empty], { q1: ["o1"] })).toEqual([]);
    expect(questionsWithoutOptions([...QUESTIONS, empty]).map((q) => q.id)).toEqual(["q3"]);
  });

  it("names the question in the message", () => {
    expect(answerProblemMessage({ code: "required", questionId: "q1" }, Q1.prompt)).toBe(
      'Answer "What brings you here?". It is required.',
    );
    expect(answerProblemMessage({ code: "one_only", questionId: "q1" }, Q1.prompt)).toMatch(/only one/);
    expect(answerProblemMessage({ code: "unknown_option", optionId: "x" })).toMatch(/Refresh/);
  });
});

describe("onboardingPending (questions before recommendations)", () => {
  it("is false when the event has no answerable questions", () => {
    expect(onboardingPending({ questions: [], answers: {}, submitted: false })).toBe(false);
    expect(onboardingPending({ questions: [{ ...Q1, options: [] }], answers: {}, submitted: false })).toBe(false);
  });

  it("is true until the attendee has saved once, even with only optional questions", () => {
    expect(onboardingPending({ questions: [Q2], answers: {}, submitted: false })).toBe(true);
    expect(onboardingPending({ questions: [Q2], answers: {}, submitted: true })).toBe(false);
  });

  it("is true again when a required question has no answer (e.g. added later)", () => {
    expect(onboardingPending({ questions: QUESTIONS, answers: { q2: ["o3"] }, submitted: true })).toBe(true);
    expect(onboardingPending({ questions: QUESTIONS, answers: { q1: ["o1"] }, submitted: true })).toBe(false);
  });
});

describe("inputs (zod)", () => {
  it("normalizes the prompt and refuses an empty or unknown kind", () => {
    const ok = createQuestionInput.safeParse({ eventId: EVENT, prompt: "  What   do you sell? ", kind: "single", required: true });
    expect(ok.success && ok.data.prompt).toBe("What do you sell?");
    expect(createQuestionInput.safeParse({ eventId: EVENT, prompt: "   ", kind: "single", required: false }).success).toBe(false);
    expect(createQuestionInput.safeParse({ eventId: EVENT, prompt: "Hi", kind: "ranking", required: false }).success).toBe(false);
    expect(createQuestionInput.safeParse({ eventId: EVENT, prompt: "x".repeat(201), kind: "single", required: false }).success).toBe(
      false,
    );
  });

  it("an option label may be empty (the tag's name is used)", () => {
    const parsed = addOptionInput.parse({ questionId: EVENT, tagId: FINTECH });
    expect(parsed.label).toBe("");
    expect(addOptionInput.safeParse({ questionId: EVENT, tagId: "not-a-uuid" }).success).toBe(false);
  });

  it("dedupes answers and refuses ids that are not uuids", () => {
    expect(saveAnswersInput.parse({ eventId: EVENT, optionIds: [FINTECH, FINTECH] }).optionIds).toEqual([FINTECH]);
    expect(saveAnswersInput.safeParse({ eventId: EVENT, optionIds: ["1; drop table"] }).success).toBe(false);
  });
});
