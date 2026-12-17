// NET-03-5: onboarding question and answer-option actions. The session is checked first, bad input
// never reaches the database, RLS refusals become one "not allowed" answer, and no database text is shown.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase } from "@/test/fake-supabase";

let db = fakeSupabase();
const revalidatePath = vi.fn();
let signedIn = true;

vi.mock("@/lib/auth/session", () => ({
  requireOrganizer: async () => {
    if (!signedIn) throw new Error("REDIRECT:/login");
    return { id: "b0000000-0000-4000-8000-000000000001" };
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));

import { addOption, createQuestion, deleteOption, deleteQuestion, moveQuestion, updateQuestion } from "./actions";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const QUESTION = "a5000000-0000-4000-8000-000000000001";
const OPTION = "a6000000-0000-4000-8000-000000000001";
const FINTECH = "d1000000-0000-4000-8000-000000000001";
const NOT_ALLOWED = "You are not allowed to do this.";
const NEW_QUESTION = { eventId: EVENT, prompt: "What brings you here?", kind: "single" as const, required: true };

beforeEach(() => {
  db = fakeSupabase();
  signedIn = true;
  revalidatePath.mockClear();
});

const argsOf = (call: { chain: string[]; args: unknown[][] }, method: string) => call.args[call.chain.indexOf(method)];

describe("session and input", () => {
  it("needs a signed-in organizer and touches nothing without one", async () => {
    signedIn = false;
    await expect(createQuestion(NEW_QUESTION)).rejects.toThrow("REDIRECT:/login");
    await expect(addOption({ questionId: QUESTION, tagId: FINTECH })).rejects.toThrow("REDIRECT:/login");
    await expect(deleteQuestion({ id: QUESTION })).rejects.toThrow("REDIRECT:/login");
    expect(db.calls).toHaveLength(0);
  });

  it.each([
    ["an empty prompt", () => createQuestion({ ...NEW_QUESTION, prompt: "   " })],
    ["an overlong prompt", () => createQuestion({ ...NEW_QUESTION, prompt: "x".repeat(201) })],
    ["an unknown kind", () => createQuestion({ ...NEW_QUESTION, kind: "ranking" as "single" })],
    ["a non-boolean required", () => updateQuestion({ id: QUESTION, prompt: "Q", kind: "single", required: "yes" as unknown as boolean })],
    ["a bad question id", () => deleteQuestion({ id: "1; drop table" })],
    ["a bad direction", () => moveQuestion({ id: QUESTION, direction: "left" as "up" })],
    ["a bad tag id", () => addOption({ questionId: QUESTION, tagId: "nope" })],
    ["an overlong answer text", () => addOption({ questionId: QUESTION, tagId: FINTECH, label: "x".repeat(101) })],
    ["a bad option id", () => deleteOption({ id: "x" })],
  ])("rejects %s before any query", async (_label, call) => {
    const result = await call();
    expect(result.ok).toBe(false);
    expect(db.calls).toHaveLength(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("questions", () => {
  it("adds a question at the end with the normalized prompt", async () => {
    db.tables.onboarding_questions = (chain) =>
      chain.includes("insert") ? { data: null, error: null } : { data: [{ id: "q", sort_order: 4 }], error: null };
    const result = await createQuestion({ ...NEW_QUESTION, prompt: "  What   brings you here? " });
    expect(result.ok).toBe(true);
    const insert = db.calls.find((c) => c.chain.includes("insert"))!;
    expect(argsOf(insert, "insert")[0]).toEqual({
      event_id: EVENT,
      prompt: "What brings you here?",
      kind: "single",
      required: true,
      sort_order: 5,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/organize/interests/questions");
    expect(revalidatePath).toHaveBeenCalledWith("/recommendations", "layout");
  });

  it("refuses a 21st question", async () => {
    db.tables.onboarding_questions = { data: Array.from({ length: 20 }, (_, i) => ({ id: `q${i}`, sort_order: i })), error: null };
    const result = await createQuestion(NEW_QUESTION);
    expect(result).toEqual({ ok: false, message: "An event can have at most 20 questions." });
    expect(db.writes()).toHaveLength(0);
  });

  it("shows a safe message when RLS refuses the insert", async () => {
    db.tables.onboarding_questions = (chain) =>
      chain.includes("insert")
        ? { data: null, error: { code: "42501", message: 'new row violates row-level security policy for table "onboarding_questions"' } }
        : { data: [], error: null };
    expect(await createQuestion(NEW_QUESTION)).toEqual({ ok: false, message: NOT_ALLOWED });
  });

  it("saves the prompt, kind and required flag, and says not allowed when no row changed", async () => {
    db.tables.onboarding_questions = { data: [{ id: QUESTION }], error: null };
    expect((await updateQuestion({ id: QUESTION, prompt: "Topics?", kind: "multiple", required: false })).ok).toBe(true);
    const update = db.calls.find((c) => c.chain.includes("update"))!;
    expect(argsOf(update, "update")[0]).toEqual({ prompt: "Topics?", kind: "multiple", required: false });

    db = fakeSupabase();
    db.tables.onboarding_questions = { data: [], error: null };
    expect(await updateQuestion({ id: QUESTION, prompt: "Topics?", kind: "multiple", required: false })).toEqual({
      ok: false,
      message: NOT_ALLOWED,
    });
  });

  it("deletes a question, or says not allowed when RLS hides it", async () => {
    db.tables.onboarding_questions = { data: [{ id: QUESTION }], error: null };
    expect(await deleteQuestion({ id: QUESTION })).toEqual({ ok: true, message: "Question deleted." });
    db.tables.onboarding_questions = { data: [], error: null };
    expect(await deleteQuestion({ id: QUESTION })).toEqual({ ok: false, message: NOT_ALLOWED });
  });

  it("moves a question by renumbering its siblings", async () => {
    db.tables.onboarding_questions = (chain) =>
      chain.includes("maybeSingle")
        ? { data: { event_id: EVENT }, error: null }
        : chain.includes("update")
          ? { data: null, error: null }
          : {
              data: [
                { id: "a5000000-0000-4000-8000-0000000000aa", prompt: "First", sort_order: 1 },
                { id: QUESTION, prompt: "Second", sort_order: 2 },
              ],
              error: null,
            };
    expect(await moveQuestion({ id: QUESTION, direction: "up" })).toEqual({ ok: true, message: "Question moved up." });
    expect(db.writes()).toHaveLength(2);
  });
});

describe("answer options", () => {
  const withQuestion = (tag: unknown, options: unknown[] = [], insertError: unknown = null) => {
    db.tables.onboarding_questions = { data: { id: QUESTION, event_id: EVENT }, error: null };
    db.tables.tags = { data: tag, error: null };
    db.tables.onboarding_options = (chain) =>
      chain.includes("insert") ? { data: null, error: insertError as null } : { data: options, error: null };
  };

  it("adds an answer mapped to the tag, named after the tag when no text is given", async () => {
    withQuestion({ id: FINTECH, name: "Fintech", archived_at: null }, [{ id: "x", tag_id: "other", sort_order: 1 }]);
    expect(await addOption({ questionId: QUESTION, tagId: FINTECH })).toEqual({ ok: true, message: 'Answer "Fintech" added.' });
    const insert = db.calls.find((c) => c.chain.includes("insert"))!;
    expect(argsOf(insert, "insert")[0]).toEqual({
      event_id: EVENT,
      question_id: QUESTION,
      tag_id: FINTECH,
      label: "Fintech",
      sort_order: 2,
    });
    // The tag is looked up in the question's own event.
    const tagRead = db.calls.find((c) => c.table === "tags")!;
    expect(tagRead.args.filter((_, i) => tagRead.chain[i] === "eq")).toEqual([
      ["id", FINTECH],
      ["event_id", EVENT],
    ]);
  });

  it("keeps the organizer's answer text", async () => {
    withQuestion({ id: FINTECH, name: "Fintech", archived_at: null });
    await addOption({ questionId: QUESTION, tagId: FINTECH, label: "  Payments  for retail " });
    const insert = db.calls.find((c) => c.chain.includes("insert"))!;
    expect((argsOf(insert, "insert")[0] as { label: string }).label).toBe("Payments for retail");
  });

  it("refuses a tag of another event, an archived tag and a tag the question already uses", async () => {
    withQuestion(null);
    expect(await addOption({ questionId: QUESTION, tagId: FINTECH })).toEqual({ ok: false, message: "Pick one of this event's tags." });
    withQuestion({ id: FINTECH, name: "Fintech", archived_at: "2026-12-01T00:00:00Z" });
    expect((await addOption({ questionId: QUESTION, tagId: FINTECH })).message).toMatch(/archived/);
    withQuestion({ id: FINTECH, name: "Fintech", archived_at: null }, [{ id: "x", tag_id: FINTECH, sort_order: 1 }]);
    expect((await addOption({ questionId: QUESTION, tagId: FINTECH })).message).toMatch(/already has an answer for "Fintech"/);
    expect(db.writes()).toHaveLength(0);
  });

  it("says not allowed for a question RLS hides", async () => {
    db.tables.onboarding_questions = { data: null, error: null };
    expect(await addOption({ questionId: QUESTION, tagId: FINTECH })).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(db.writes()).toHaveLength(0);
  });

  it("turns a lost race on the unique index into the plain message", async () => {
    withQuestion({ id: FINTECH, name: "Fintech", archived_at: null }, [], { code: "23505", message: "onboarding_options_question_tag_key" });
    const result = await addOption({ questionId: QUESTION, tagId: FINTECH });
    expect(result.message).toBe('This question already has an answer for "Fintech".');
  });

  it("removes an answer, or says not allowed", async () => {
    db.tables.onboarding_options = { data: [{ id: OPTION }], error: null };
    expect(await deleteOption({ id: OPTION })).toEqual({ ok: true, message: "Answer removed." });
    db.tables.onboarding_options = { data: [], error: null };
    expect(await deleteOption({ id: OPTION })).toEqual({ ok: false, message: NOT_ALLOWED });
  });
});
