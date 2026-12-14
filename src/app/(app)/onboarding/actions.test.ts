// NET-03-5: an attendee saves their onboarding answers. Input is checked with zod and the shared rules
// (messages name the question), only set_my_onboarding_answers() writes, and no database text is shown.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NETWORKING_ERRORS } from "@/lib/domain/errors";
import { fakeSupabase } from "@/test/fake-supabase";

let db = fakeSupabase();
const revalidatePath = vi.fn();
let signedIn = true;

vi.mock("@/lib/auth/session", () => ({
  requireUser: async () => {
    if (!signedIn) throw new Error("REDIRECT:/login");
    return { id: "b0000000-0000-4000-8000-000000000016" };
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));

import { saveMyAnswers } from "./actions";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const ME = "c0000000-0000-4000-8000-000000000006";
const Q1 = "a5000000-0000-4000-8000-000000000001";
const Q2 = "a5000000-0000-4000-8000-000000000002";
const O1 = "a6000000-0000-4000-8000-000000000001";
const O2 = "a6000000-0000-4000-8000-000000000002";
const O3 = "a6000000-0000-4000-8000-000000000003";

function seed(rpc: (name: string) => { data: unknown; error: { code: string; message?: string } | null } = () => ({ data: null, error: null })) {
  db.tables.onboarding_questions = {
    data: [
      { id: Q1, prompt: "What brings you here?", kind: "single", required: true, sort_order: 1 },
      { id: Q2, prompt: "Which topics?", kind: "multiple", required: false, sort_order: 2 },
    ],
    error: null,
  };
  db.tables.onboarding_options = {
    data: [
      { id: O1, question_id: Q1, tag_id: "d1000000-0000-4000-8000-000000000001", label: "Fintech", sort_order: 1 },
      { id: O2, question_id: Q1, tag_id: "d1000000-0000-4000-8000-000000000002", label: "Agritech", sort_order: 2 },
      { id: O3, question_id: Q2, tag_id: "d1000000-0000-4000-8000-000000000011", label: "AI", sort_order: 1 },
    ],
    error: null,
  };
  db.rpc.mockImplementation(async (name: unknown) =>
    name === "my_attendee_id" ? { data: ME, error: null } : rpc(name as string),
  );
}

beforeEach(() => {
  db = fakeSupabase();
  signedIn = true;
  revalidatePath.mockClear();
});

const rpcNames = () => db.rpc.mock.calls.map((c) => c[0]);

describe("saveMyAnswers", () => {
  it("needs a signed-in user", async () => {
    signedIn = false;
    await expect(saveMyAnswers({ eventId: EVENT, optionIds: [O1] })).rejects.toThrow("REDIRECT:/login");
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("rejects ids that are not uuids before any query", async () => {
    const result = await saveMyAnswers({ eventId: EVENT, optionIds: ["1; drop table"] });
    expect(result.ok).toBe(false);
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.calls).toHaveLength(0);
  });

  it("refuses someone who has not joined the event", async () => {
    db.rpc.mockResolvedValue({ data: null, error: null });
    expect(await saveMyAnswers({ eventId: EVENT, optionIds: [O1] })).toEqual({ ok: false, message: NETWORKING_ERRORS.NW003 });
    expect(rpcNames()).toEqual(["my_attendee_id"]);
  });

  it("names the required question that has no answer, and saves nothing", async () => {
    seed();
    const result = await saveMyAnswers({ eventId: EVENT, optionIds: [O3] });
    expect(result).toEqual({ ok: false, message: 'Answer "What brings you here?". It is required.' });
    expect(rpcNames()).toEqual(["my_attendee_id"]);
  });

  it("refuses two answers to a single-choice question", async () => {
    seed();
    const result = await saveMyAnswers({ eventId: EVENT, optionIds: [O1, O2] });
    expect(result).toEqual({ ok: false, message: 'Pick only one answer for "What brings you here?".' });
    expect(rpcNames()).toEqual(["my_attendee_id"]);
  });

  it("refuses an option that is not one of the event's", async () => {
    seed();
    const result = await saveMyAnswers({ eventId: EVENT, optionIds: [O1, "a6000000-0000-4000-8000-0000000000ff"] });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/no longer available/);
    expect(rpcNames()).toEqual(["my_attendee_id"]);
  });

  it("saves through the RPC and refreshes the pages that use interests", async () => {
    seed();
    const result = await saveMyAnswers({ eventId: EVENT, optionIds: [O1, O3, O3] });
    expect(result.ok).toBe(true);
    expect(db.rpc).toHaveBeenLastCalledWith("set_my_onboarding_answers", { event: EVENT, option_ids: [O1, O3] });
    expect(db.writes()).toHaveLength(0); // only the RPC writes
    expect(revalidatePath).toHaveBeenCalledWith("/profile");
    expect(revalidatePath).toHaveBeenCalledWith("/recommendations", "layout");
  });

  it("explains the interest limit and never shows database text", async () => {
    seed(() => ({ data: null, error: { code: "NW010", message: "at most 10 tags per kind" } }));
    const limit = await saveMyAnswers({ eventId: EVENT, optionIds: [O1] });
    expect(limit.ok).toBe(false);
    expect(limit.message).toMatch(/more than 10 interests/);

    db = fakeSupabase();
    seed(() => ({ data: null, error: { code: "XX000", message: 'function networking.set_my_onboarding_answers failed at "attendee_tags_pkey"' } }));
    expect(await saveMyAnswers({ eventId: EVENT, optionIds: [O1] })).toEqual({
      ok: false,
      message: "Something went wrong. Please try again.",
    });
  });

  it("passes the database's own answer rules through (NW021 when a question was made required meanwhile)", async () => {
    seed(() => ({ data: null, error: { code: "NW021" } }));
    expect(await saveMyAnswers({ eventId: EVENT, optionIds: [O1] })).toEqual({ ok: false, message: NETWORKING_ERRORS.NW021 });
  });
});
