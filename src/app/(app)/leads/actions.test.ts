import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase } from "@/test/fake-supabase";

const requireUser = vi.fn();
const revalidatePath = vi.fn();
const fake = fakeSupabase();

vi.mock("@/lib/auth/session", () => ({ requireUser: () => requireUser() }));
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => fake.client }));

import { setNoteShared } from "./actions";

const CONTACT = "30000000-0000-4000-8000-000000000001";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  fake.calls.length = 0;
  requireUser.mockResolvedValue({ id: "user-5" });
  fake.tables.contacts = { data: [{ id: CONTACT }], error: null };
});

describe("setNoteShared (server action)", () => {
  it("signs the caller in first: a signed-out visitor never reaches the database", async () => {
    requireUser.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(setNoteShared(null, form({ contactId: CONTACT, shared: "true" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(fake.calls).toHaveLength(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("shares a note and refreshes the sponsor's page and the organizers' reports", async () => {
    const result = await setNoteShared(null, form({ contactId: CONTACT, shared: "true" }));
    expect(result).toEqual({ ok: true, message: "The note is now shared with the organizers." });
    expect(fake.calls[0].table).toBe("contacts");
    expect(fake.calls[0].chain).toEqual(["update", "eq", "select"]);
    expect(revalidatePath).toHaveBeenCalledWith("/leads");
    expect(revalidatePath).toHaveBeenCalledWith("/organize/leads", "layout");
  });

  it("makes a note private again", async () => {
    const result = await setNoteShared(null, form({ contactId: CONTACT, shared: "false" }));
    expect(result).toEqual({ ok: true, message: "The note is private again." });
  });

  it.each([
    ["no contact id", { shared: "true" }],
    ["a contact id that is not a uuid", { contactId: "1 or 1=1", shared: "true" }],
    ["a value that is not true or false", { contactId: CONTACT, shared: "yes" }],
    ["no value", { contactId: CONTACT }],
    ["nothing", {}],
  ])("rejects %s before any database call", async (_name, fields) => {
    const result = await setNoteShared(null, form(fields));
    expect(result).toEqual({ ok: false, message: "That contact is not valid." });
    expect(fake.calls).toHaveLength(0);
  });

  it("someone else's contact matches no row (RLS) and gets the same not-found answer", async () => {
    fake.tables.contacts = { data: [], error: null };
    const result = await setNoteShared(null, form({ contactId: CONTACT, shared: "true" }));
    expect(result).toEqual({ ok: false, message: "We could not find that contact." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("a database error is a fixed message, never its text", async () => {
    fake.tables.contacts = { data: null, error: { code: "XX000", message: "relation \"secret\" does not exist" } };
    const result = await setNoteShared(null, form({ contactId: CONTACT, shared: "true" }));
    expect(result).toEqual({ ok: false, message: "Something went wrong. Please try again." });
  });

  it("a thrown error is a fixed message too", async () => {
    fake.tables.contacts = () => {
      throw new Error("ECONNRESET 10.0.0.5");
    };
    const result = await setNoteShared(null, form({ contactId: CONTACT, shared: "true" }));
    expect(result?.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("ECONNRESET");
  });

  it("only changes note_shared: no other column can be sent through the form", async () => {
    const source = (await import("node:fs")).readFileSync(new URL("./actions.ts", import.meta.url), "utf8");
    expect(source).toMatch(/\.update\(\{ note_shared: shared \}\)/);
  });
});
