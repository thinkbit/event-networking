// NET-07-3: the contacts server actions. Sign-in is checked first, inputs are validated on the
// server, a wrong badge code is recorded towards the per-user limit (record_badge_failure, then
// NW015 for every code), and errors are fixed texts that never say why a save was refused.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NETWORKING_ERRORS } from "@/lib/domain/errors";
import { fakeSupabase } from "@/test/fake-supabase";

let db = fakeSupabase();
const requireUser = vi.fn();
const setActiveEventCookie = vi.fn();

vi.mock("@/lib/auth/session", () => ({ requireUser: () => requireUser() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));
vi.mock("@/lib/attendee/event-cookie", () => ({ setActiveEventCookie: (id: string) => setActiveEventCookie(id) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

import { saveContactByCode, updateContactNote } from "./actions";

const CODE = "0123456789abcdef0123456789abcdef";
const CONTACT = "f0000000-0000-4000-8000-000000000001";
const form = (code: string) => {
  const data = new FormData();
  data.set("code", code);
  return data;
};
const rpcNames = () => db.rpc.mock.calls.map((c) => c[0]);
const saveFails = (code: string, message = "") =>
  db.rpc.mockImplementation(async (name: unknown) =>
    name === "save_contact_by_badge" ? { data: null, error: { code, message } } : { data: null, error: null },
  );

beforeEach(() => {
  db = fakeSupabase();
  requireUser.mockReset().mockResolvedValue({ id: "b0000000-0000-4000-8000-000000000013" });
  setActiveEventCookie.mockReset();
});

describe("sign-in comes first", () => {
  it("never touches the database when signed out", async () => {
    requireUser.mockRejectedValue(new Error("REDIRECT:/login"));
    await expect(saveContactByCode({}, form(CODE))).rejects.toThrow("REDIRECT:/login");
    await expect(updateContactNote({ contactId: CONTACT, note: "x" })).rejects.toThrow("REDIRECT:/login");
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.calls).toEqual([]);
  });
});

describe("saveContactByCode: wrong badge codes are rate-limited", () => {
  it("records a wrong code (NW005) and explains it in plain words", async () => {
    saveFails("NW005", "unknown badge");
    const state = await saveContactByCode({}, form(CODE));
    expect(state.error).toBe("We could not find that badge. Check the code, or scan the QR again.");
    expect(rpcNames()).toEqual(["save_contact_by_badge", "record_badge_failure"]);
  });

  it("shows the NW015 message and records nothing more once limited", async () => {
    saveFails("NW015", "too many wrong badge codes, try again later");
    const state = await saveContactByCode({}, form(CODE));
    expect(state.error).toBe(NETWORKING_ERRORS.NW015);
    expect(rpcNames()).toEqual(["save_contact_by_badge"]);
  });

  it("does not count a valid code that cannot be saved (yourself, a block) as a wrong guess", async () => {
    saveFails("NW003", "cannot save this contact");
    const state = await saveContactByCode({}, form(CODE));
    expect(state.error).toBe("You cannot save this badge as a contact. Check that it is not your own badge.");
    expect(state.error).not.toMatch(/block/i);
    expect(rpcNames()).toEqual(["save_contact_by_badge"]);
  });

  it("does not record a success", async () => {
    db.rpc.mockResolvedValue({ data: CONTACT, error: null });
    db.tables.contacts = { data: { event_id: "e0000000-0000-4000-8000-000000000001" }, error: null };
    await expect(saveContactByCode({}, form(CODE))).rejects.toThrow("REDIRECT:/contacts?result=saved");
    expect(rpcNames()).toEqual(["save_contact_by_badge"]);
    expect(setActiveEventCookie).toHaveBeenCalledWith("e0000000-0000-4000-8000-000000000001");
  });

  it("sends only the clean lower-case code, also from a pasted badge link", async () => {
    db.rpc.mockResolvedValue({ data: null, error: null });
    await expect(saveContactByCode({}, form(` https://example.ph/contacts/add?code=${CODE.toUpperCase()} `))).rejects.toThrow("REDIRECT:");
    expect(db.rpc).toHaveBeenCalledWith("save_contact_by_badge", { code: CODE });
  });

  it.each([
    ["too short", CODE.slice(1)],
    ["too long", `${CODE}0`],
    ["not hex", "z".repeat(32)],
    ["a link to another page", "https://example.ph/contacts/add?other=1"],
    ["empty", ""],
    ["huge", "a".repeat(30_000)],
  ])("refuses a code that is %s without calling the database", async (_, code) => {
    const state = await saveContactByCode({}, form(code));
    expect(state.error).toMatch(/does not look like a badge code/);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("never passes database text through", async () => {
    saveFails("XX000", 'duplicate key value violates unique constraint "attendees_badge_code_key"');
    const state = await saveContactByCode({}, form(CODE));
    expect(state.error).toBe("Something went wrong. Please try again.");
    expect(rpcNames()).toEqual(["save_contact_by_badge"]);
  });
});

describe("updateContactNote", () => {
  it("saves the normalized note on the caller's contact", async () => {
    db.tables.contacts = { data: [{ id: CONTACT }], error: null };
    expect(await updateContactNote({ contactId: CONTACT, note: "  Call\r\nback\u0007  " })).toEqual({ ok: true, note: "Call\nback" });
    const [update] = db.writes();
    expect(update.table).toBe("contacts");
    expect(update.args[update.chain.indexOf("update")]).toEqual([{ note: "Call\nback" }]);
    expect(update.args[update.chain.indexOf("eq")]).toEqual(["id", CONTACT]);
  });

  it("answers 'not allowed' for someone else's contact (RLS matches no row)", async () => {
    db.tables.contacts = { data: [], error: null };
    expect(await updateContactNote({ contactId: CONTACT, note: "Mine now" })).toEqual({ ok: false, error: NETWORKING_ERRORS.NW003 });
  });

  it.each([
    ["a contact id that is not a uuid", { contactId: "1 or 1=1", note: "x" }],
    ["a note over 2,000 characters", { contactId: CONTACT, note: "a".repeat(2001) }],
    ["a note that is not text", { contactId: CONTACT, note: 42 }],
  ])("refuses %s without writing", async (_, input) => {
    const result = await updateContactNote(input as never);
    expect(result.ok).toBe(false);
    expect(db.writes()).toEqual([]);
  });

  it("never passes database text through", async () => {
    db.tables.contacts = { data: null, error: { code: "XX000", message: 'relation "networking.contacts" failed' } };
    expect(await updateContactNote({ contactId: CONTACT, note: "x" })).toEqual({ ok: false, error: "Something went wrong. Please try again." });
  });
});
