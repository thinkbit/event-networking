// NET-07-3: the messaging server actions. Sign-in is checked first, every input is validated on the
// server (uuids, 1 to 1,000 characters after normalizing) before anything reaches the database, the
// sender is never taken from the client, and errors are fixed texts (rate limit NW014 included).
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NETWORKING_ERRORS } from "@/lib/domain/errors";
import { fakeSupabase } from "@/test/fake-supabase";

let db = fakeSupabase();
const requireUser = vi.fn();
const myAttendeeId = vi.fn();
const loadThreadMessages = vi.fn();
const markThreadRead = vi.fn();
const canMessage = vi.fn();

vi.mock("@/lib/auth/session", () => ({ requireUser: () => requireUser() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));
vi.mock("@/lib/attendee/messages", () => ({
  myAttendeeId: (eventId: string) => myAttendeeId(eventId),
  loadThreadMessages: (...args: unknown[]) => loadThreadMessages(...args),
  markThreadRead: (...args: unknown[]) => markThreadRead(...args),
  canMessage: (...args: unknown[]) => canMessage(...args),
}));

import { pollThread, sendMessage } from "./actions";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const ME = "c0000000-0000-4000-8000-000000000001";
const OTHER = "c0000000-0000-4000-8000-000000000002";
const MESSAGE = {
  id: "d0000000-0000-4000-8000-000000000001",
  senderId: ME,
  recipientId: OTHER,
  body: "Sample hello",
  createdAt: "2026-12-10T01:00:00Z",
  readAt: null,
};

beforeEach(() => {
  db = fakeSupabase();
  requireUser.mockReset().mockResolvedValue({ id: "b0000000-0000-4000-8000-000000000011" });
  myAttendeeId.mockReset().mockResolvedValue(ME);
  loadThreadMessages.mockReset().mockResolvedValue([MESSAGE]);
  markThreadRead.mockReset().mockResolvedValue(0);
  canMessage.mockReset().mockResolvedValue(true);
});

const send = (body: unknown, overrides: Record<string, unknown> = {}) =>
  sendMessage({ eventId: EVENT, recipientId: OTHER, body, ...overrides } as never);

describe("sign-in comes first", () => {
  it("never touches the database when signed out", async () => {
    requireUser.mockRejectedValue(new Error("REDIRECT:/login"));
    await expect(send("Hi")).rejects.toThrow("REDIRECT:/login");
    await expect(pollThread({ eventId: EVENT, otherId: OTHER })).rejects.toThrow("REDIRECT:/login");
    expect(db.rpc).not.toHaveBeenCalled();
    expect(myAttendeeId).not.toHaveBeenCalled();
    expect(loadThreadMessages).not.toHaveBeenCalled();
  });
});

describe("sendMessage validates on the server", () => {
  it("sends the normalized body to send_message, with no sender id", async () => {
    const result = await send("  Hello\r\nthere\u0000  ");
    expect(db.rpc).toHaveBeenCalledTimes(1);
    expect(db.rpc).toHaveBeenCalledWith("send_message", { p_recipient: OTHER, p_body: "Hello\nthere" });
    expect(result).toEqual({ ok: true, messages: [MESSAGE], canSend: true });
  });

  it("accepts exactly 1,000 characters, counted as characters (emoji are one each)", async () => {
    await send("a".repeat(1000));
    await send("😀".repeat(1000));
    expect(db.rpc).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["1,001 characters", "a".repeat(1001), "Messages can be up to 1,000 characters."],
    ["1,001 emoji", "😀".repeat(1001), "Messages can be up to 1,000 characters."],
    ["a pasted file", "a".repeat(50_000), "Messages can be up to 1,000 characters."],
    ["an empty body", "", "Write a message first."],
    ["only whitespace", " \n\t \r\n ", "Write a message first."],
    ["only control characters", "\u0000\u0007", "Write a message first."],
    ["a number", 42, "Write a message first."],
    ["no body", undefined, "Write a message first."],
  ])("refuses %s without calling the database", async (_, body, message) => {
    expect(await send(body)).toEqual({ ok: false, error: message });
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["recipient", { recipientId: "not-a-uuid" }],
    ["recipient (SQL-ish)", { recipientId: `${OTHER}' or '1'='1` }],
    ["event", { eventId: "e1" }],
  ])("refuses a %s that is not a uuid", async (_, overrides) => {
    const result = await send("Hi", overrides);
    expect(result.ok).toBe(false);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("ignores a sender id sent by the client", async () => {
    await send("Hi", { senderId: "c0000000-0000-4000-8000-000000000009", sender_attendee_id: "c0000000-0000-4000-8000-000000000009" });
    expect(db.rpc).toHaveBeenCalledWith("send_message", { p_recipient: OTHER, p_body: "Hi" });
  });
});

describe("sendMessage errors are fixed texts", () => {
  const fails = (code: string, message = "") => db.rpc.mockResolvedValue({ data: null, error: { code, message } });

  it("shows the rate limit message for NW014 and keeps the thread as it was", async () => {
    fails("NW014", "too many messages, wait a minute");
    expect(await send("Hi")).toEqual({ ok: false, error: NETWORKING_ERRORS.NW014 });
    expect(loadThreadMessages).not.toHaveBeenCalled();
  });

  it("does not say why sending is not allowed (no meeting, a block either way)", async () => {
    fails("NW003", "blocked by Sample Attendee 02");
    const result = await send("Hi");
    expect(result).toEqual({ ok: false, error: "You can message this person once you have a meeting with them that is not cancelled." });
    expect(JSON.stringify(result)).not.toMatch(/block/i);
  });

  it("explains the length limit for 23514 from the database", async () => {
    fails("23514", 'new row for relation "messages" violates check constraint "messages_body_length"');
    expect(await send("Hi")).toEqual({ ok: false, error: "Messages can be 1 to 1,000 characters." });
  });

  it("never passes database text through", async () => {
    fails("XX000", 'function networking.send_message(uuid, text) failed near "attendees"');
    const result = await send("Hi");
    expect(result).toEqual({ ok: false, error: "Something went wrong. Please try again." });
  });
});

describe("pollThread", () => {
  it("reads only the caller's own thread: 'me' comes from the session, not the client", async () => {
    const result = await pollThread({ eventId: EVENT, otherId: OTHER, markRead: true, meId: "c0000000-0000-4000-8000-000000000009" } as never);
    expect(myAttendeeId).toHaveBeenCalledWith(EVENT);
    expect(markThreadRead).toHaveBeenCalledWith(EVENT, ME, OTHER);
    expect(loadThreadMessages).toHaveBeenCalledWith(EVENT, ME, OTHER);
    expect(canMessage).toHaveBeenCalledWith(ME, OTHER);
    expect(result).toEqual({ ok: true, messages: [MESSAGE], canSend: true });
  });

  it("does not mark anything read unless asked", async () => {
    await pollThread({ eventId: EVENT, otherId: OTHER });
    expect(markThreadRead).not.toHaveBeenCalled();
  });

  it("reports a closed thread at once after a block (can_message is false)", async () => {
    canMessage.mockResolvedValue(false);
    expect(await pollThread({ eventId: EVENT, otherId: OTHER })).toEqual({ ok: true, messages: [MESSAGE], canSend: false });
  });

  it.each([
    ["not joined", null, OTHER],
    ["yourself", ME, ME],
  ])("is not allowed when the caller is %s", async (_, me, other) => {
    myAttendeeId.mockResolvedValue(me);
    expect(await pollThread({ eventId: EVENT, otherId: other })).toEqual({ ok: false, error: NETWORKING_ERRORS.NW003 });
    expect(loadThreadMessages).not.toHaveBeenCalled();
  });

  it("refuses ids that are not uuids before reading anything", async () => {
    expect((await pollThread({ eventId: EVENT, otherId: "x" })).ok).toBe(false);
    expect((await pollThread({ eventId: "x", otherId: OTHER })).ok).toBe(false);
    expect(myAttendeeId).not.toHaveBeenCalled();
  });

  it("turns a failed read into a fixed message", async () => {
    loadThreadMessages.mockRejectedValue(new Error('permission denied for table "messages"'));
    expect(await pollThread({ eventId: EVENT, otherId: OTHER })).toEqual({ ok: false, error: "Something went wrong. Please try again." });
  });
});
