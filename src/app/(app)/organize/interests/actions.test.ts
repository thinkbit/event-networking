// NET-03-3: tag and category actions. The session is checked first, bad input never reaches the
// database, an RLS refusal becomes one "not allowed" answer, and no database text is ever shown.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase } from "@/test/fake-supabase";

let db = fakeSupabase();
const revalidatePath = vi.fn();
let signedIn = true;
let organizer = true;

vi.mock("@/lib/auth/session", () => ({
  requireOrganizer: async () => {
    if (!signedIn) throw new Error("REDIRECT:/login");
    if (!organizer) throw new Error("REDIRECT:/forbidden");
    return { id: "b0000000-0000-4000-8000-000000000001" };
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));

import {
  createCategory,
  createTag,
  moveCategory,
  moveTag,
  renameCategory,
  renameTag,
  setTagArchived,
} from "./actions";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const CATEGORY = "d0000000-0000-4000-8000-000000000001";
const TAG = "d1000000-0000-4000-8000-000000000001";
const NOT_ALLOWED = "You are not allowed to do this.";
const GENERIC = "Something went wrong. Please try again.";

// What a database error can carry: SQL, table and constraint names, hints and a stack.
const LEAKY = {
  code: "XX000",
  message: 'insert or update on table "tags" violates foreign key constraint "tags_category_fk"',
  details: "Key (event_id, category_id)=(e0000000, d0000000) is not present in table \"tag_categories\".",
  hint: "select * from networking.tags where id = 1",
  stack: "Error: at PostgrestBuilder.then (/app/node_modules/@supabase/postgrest-js/dist/index.js:1:1)",
};

beforeEach(() => {
  db = fakeSupabase();
  signedIn = true;
  organizer = true;
  revalidatePath.mockClear();
});

const argsOf = (call: { chain: string[]; args: unknown[][] }, method: string) => call.args[call.chain.indexOf(method)];

const ALL_ACTIONS: [string, () => Promise<unknown>][] = [
  ["createCategory", () => createCategory({ eventId: EVENT, name: "Industry" })],
  ["renameCategory", () => renameCategory({ id: CATEGORY, name: "Sector" })],
  ["moveCategory", () => moveCategory({ id: CATEGORY, direction: "down" })],
  ["createTag", () => createTag({ eventId: EVENT, categoryId: CATEGORY, name: "Fintech" })],
  ["renameTag", () => renameTag({ id: TAG, name: "Financial technology" })],
  ["moveTag", () => moveTag({ id: TAG, direction: "up" })],
  ["setTagArchived", () => setTagArchived({ id: TAG, archived: true })],
];

describe("who may call the actions", () => {
  it.each(ALL_ACTIONS)("%s needs a signed-in user and touches nothing without one", async (_name, call) => {
    signedIn = false;
    await expect(call()).rejects.toThrow("REDIRECT:/login");
    expect(db.calls).toHaveLength(0);
    expect(db.rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each(ALL_ACTIONS)("%s needs an organizer role and touches nothing for an attendee", async (_name, call) => {
    organizer = false;
    await expect(call()).rejects.toThrow("REDIRECT:/forbidden");
    expect(db.calls).toHaveLength(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("input validation (zod, before any query)", () => {
  it.each([
    ["an empty category name", () => createCategory({ eventId: EVENT, name: "   " })],
    ["an overlong category name", () => createCategory({ eventId: EVENT, name: "x".repeat(101) })],
    ["a bad event id", () => createCategory({ eventId: "nope", name: "Industry" })],
    ["a missing event id", () => createCategory({ name: "Industry" } as never)],
    ["no input at all", () => createCategory(undefined as never)],
    ["a non-string name", () => createTag({ eventId: EVENT, categoryId: CATEGORY, name: 42 as unknown as string })],
    ["a bad category id", () => createTag({ eventId: EVENT, categoryId: "1; drop table tags", name: "Fintech" })],
    ["an overlong tag name", () => renameTag({ id: TAG, name: "x".repeat(101) })],
    ["a bad tag id", () => renameTag({ id: "../../etc/passwd", name: "Fintech" })],
    ["a bad direction", () => moveTag({ id: TAG, direction: "sideways" as "up" })],
    ["a bad category move", () => moveCategory({ id: "x", direction: "up" })],
    ["a non-boolean archive flag", () => setTagArchived({ id: TAG, archived: "yes" as unknown as boolean })],
  ])("rejects %s with a plain message", async (_label, call) => {
    const result = (await call()) as { ok: boolean; message: string };
    expect(result.ok).toBe(false);
    expect(result.message).toBeTruthy();
    expect(result.message).not.toMatch(/zod|ZodError|undefined|\[object|invalid_type|expected|received|Invalid input|Invalid option|at .*\(/);
    expect(db.calls).toHaveLength(0);
    expect(db.rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("normalizes names before they are stored", async () => {
    db.tables.tags = (chain) => (chain.includes("insert") ? { data: null, error: null } : { data: [], error: null });
    expect(await createTag({ eventId: EVENT, categoryId: CATEGORY, name: "  Cloud    hosting " })).toEqual({
      ok: true,
      message: 'Tag "Cloud hosting" added.',
    });
    expect(argsOf(db.writes()[0], "insert")).toEqual([
      { event_id: EVENT, category_id: CATEGORY, name: "Cloud hosting", sort_order: 1 },
    ]);
  });
});

describe("refusals and errors never show database text", () => {
  it("answers 'not allowed' when RLS hides the row (another organization's tag or category)", async () => {
    // RLS leaves no rows: lists come back empty, a single-row lookup comes back null.
    const hidden = (chain: string[]) => ({ data: chain.includes("maybeSingle") ? null : [], error: null });
    db.tables.tags = hidden;
    db.tables.tag_categories = hidden;
    expect(await renameTag({ id: TAG, name: "Intrusion" })).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(await setTagArchived({ id: TAG, archived: true })).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(await renameCategory({ id: CATEGORY, name: "Intrusion" })).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(await moveTag({ id: TAG, direction: "up" })).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(await moveCategory({ id: CATEGORY, direction: "up" })).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("answers 'not allowed' for an insert RLS refuses (42501), not the raw policy error", async () => {
    const policy = { code: "42501", message: 'new row violates row-level security policy for table "tags"' };
    db.tables.tags = (chain) => (chain.includes("insert") ? { data: null, error: policy } : { data: [], error: null });
    db.tables.tag_categories = (chain) => (chain.includes("insert") ? { data: null, error: policy } : { data: [], error: null });
    const tag = await createTag({ eventId: EVENT, categoryId: CATEGORY, name: "Fintech" });
    const category = await createCategory({ eventId: EVENT, name: "Industry" });
    expect(tag).toEqual({ ok: false, message: NOT_ALLOWED });
    expect(category).toEqual({ ok: false, message: NOT_ALLOWED });
  });

  it("refuses a name already used in the event before inserting, and says which one", async () => {
    db.tables.tags = { data: [{ id: TAG, name: "Fintech", category_id: CATEGORY, sort_order: 1 }], error: null };
    expect(await createTag({ eventId: EVENT, categoryId: CATEGORY, name: " FINTECH" })).toEqual({
      ok: false,
      message: 'A tag named "FINTECH" already exists in this event. Pick another name.',
    });
    expect(db.writes()).toHaveLength(0);
  });

  it("explains a rename that clashes (23505) without the constraint name", async () => {
    db.tables.tags = { data: null, error: { code: "23505", message: 'duplicate key value violates unique constraint "tags_event_name_key"' } };
    const result = await renameTag({ id: TAG, name: "AI" });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toMatch(/tags_event_name_key|duplicate key|constraint/);
  });

  it.each([
    ["createCategory", () => createCategory({ eventId: EVENT, name: "Industry" }), "tag_categories"],
    ["renameCategory", () => renameCategory({ id: CATEGORY, name: "Sector" }), "tag_categories"],
    ["createTag", () => createTag({ eventId: EVENT, categoryId: CATEGORY, name: "Fintech" }), "tags"],
    ["renameTag", () => renameTag({ id: TAG, name: "AI" }), "tags"],
    ["setTagArchived", () => setTagArchived({ id: TAG, archived: true }), "tags"],
  ] as const)("%s turns any other database error into one generic answer", async (_name, call, table) => {
    db.tables[table] = (chain) => (chain.includes("select") && !chain.includes("update") && !chain.includes("insert") ? { data: [], error: null } : { data: null, error: LEAKY });
    const result = await call();
    expect(result).toEqual({ ok: false, message: GENERIC });
    expect(JSON.stringify(result)).not.toMatch(/tags_category_fk|violates|select \*|postgrest|node_modules|networking\.|tag_categories/);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("does not leak when the reordering of tags fails halfway", async () => {
    db.tables.tags = (chain) =>
      chain.includes("maybeSingle")
        ? { data: { category_id: CATEGORY }, error: null }
        : chain.includes("update")
          ? { data: null, error: LEAKY }
          : { data: [{ id: TAG, name: "A", sort_order: 1 }, { id: "d1000000-0000-4000-8000-000000000002", name: "B", sort_order: 2 }], error: null };
    const result = await moveTag({ id: "d1000000-0000-4000-8000-000000000002", direction: "up" });
    expect(result).toEqual({ ok: false, message: GENERIC });
  });
});

describe("what a successful call writes", () => {
  it("says which tag or category moved, so a screen reader hears it", async () => {
    const OTHER = "d1000000-0000-4000-8000-000000000002";
    db.tables.tags = (chain) =>
      chain.includes("maybeSingle")
        ? { data: { category_id: CATEGORY }, error: null }
        : chain.includes("update")
          ? { data: null, error: null }
          : { data: [{ id: TAG, name: "Fintech", sort_order: 1 }, { id: OTHER, name: "Agritech", sort_order: 2 }], error: null };
    expect(await moveTag({ id: OTHER, direction: "up" })).toEqual({ ok: true, message: "Agritech moved up." });

    db.tables.tag_categories = (chain) =>
      chain.includes("maybeSingle")
        ? { data: { event_id: EVENT }, error: null }
        : chain.includes("update")
          ? { data: null, error: null }
          : { data: [{ id: CATEGORY, name: "Industry", sort_order: 1 }, { id: "d0000000-0000-4000-8000-000000000002", name: "Topic", sort_order: 2 }], error: null };
    expect(await moveCategory({ id: CATEGORY, direction: "down" })).toEqual({ ok: true, message: "Industry moved down." });
  });

  it("archives with a timestamp and restores with null", async () => {
    db.tables.tags = { data: [{ id: TAG }], error: null };
    await setTagArchived({ id: TAG, archived: true });
    await setTagArchived({ id: TAG, archived: false });
    const [archive, restore] = db.writes().map((w) => argsOf(w, "update")[0] as { archived_at: string | null });
    expect(typeof archive.archived_at).toBe("string");
    expect(Number.isNaN(Date.parse(archive.archived_at as string))).toBe(false);
    expect(restore.archived_at).toBeNull();
  });

  it("revalidates only the tags page", async () => {
    db.tables.tags = { data: [{ id: TAG }], error: null };
    await renameTag({ id: TAG, name: "Financial technology" });
    expect(revalidatePath).toHaveBeenCalledTimes(1);
    expect(revalidatePath).toHaveBeenCalledWith("/organize/interests");
  });
});
