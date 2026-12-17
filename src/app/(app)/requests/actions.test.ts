import { beforeEach, describe, expect, it, vi } from "vitest";

const requireUser = vi.fn();
const revalidatePath = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT ${url}`);
});
const rpc = vi.fn();
const maybeSingle = vi.fn();
const loadMyAttendances = vi.fn();
const loadBusySlotIds = vi.fn();
const loadRequestSlotEnd = vi.fn();
const loadRequestLimits = vi.fn();

vi.mock("@/lib/auth/session", () => ({ requireUser: () => requireUser() }));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => revalidatePath(path) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url) }));
vi.mock("@/lib/attendee/attendance", () => ({ loadMyAttendances: () => loadMyAttendances() }));
vi.mock("@/lib/meetings/limits", () => ({ loadRequestLimits: (id: string) => loadRequestLimits(id) }));
vi.mock("@/lib/meetings/requests", () => ({
  loadBusySlotIds: (id: string) => loadBusySlotIds(id),
  loadRequestSlotEnd: (id: string) => loadRequestSlotEnd(id),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
  }),
}));

import { acceptRequest, cancelRequest, declineRequest, sendRequest } from "./actions";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const ME = "c0000000-0000-4000-8000-000000000001";
const TO = "c0000000-0000-4000-8000-000000000004";
const SLOT = "10000000-0000-4000-8000-000000000001";
const REQUEST = "92000000-0000-4000-8000-000000000002";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const send = (fields: Record<string, string> = {}) =>
  sendRequest({}, form({ toAttendeeId: TO, slotId: SLOT, message: "Sample hello", ...fields }));

beforeEach(() => {
  vi.clearAllMocks();
  requireUser.mockResolvedValue({ id: "user-1" });
  maybeSingle.mockResolvedValue({ data: { event_id: EVENT }, error: null });
  loadMyAttendances.mockResolvedValue([{ attendeeId: ME, event: { id: EVENT } }]);
  loadBusySlotIds.mockResolvedValue([]);
  loadRequestSlotEnd.mockResolvedValue("2999-01-01T00:00:00Z");
  rpc.mockResolvedValue({ data: "new-id", error: null });
  loadRequestLimits.mockResolvedValue({ maxRequestsPerDay: 5, maxPendingRequests: 3 });
});

describe("sendRequest over the organizer's request limits (NET-06-5)", () => {
  it("names the daily limit and its number", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "NW016", message: "daily request limit reached (5 per day)" } });
    const result = await send();
    expect(result.error).toContain("limit of 5 requests per day");
    expect(loadRequestLimits).toHaveBeenCalledWith(EVENT);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("names the pending limit and its number", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "NW017", message: "pending request limit reached (3 at once)" } });
    const result = await send();
    expect(result.error).toContain("limit of 3 pending requests at once");
  });

  it("falls back to the fixed message when the limits cannot be read", async () => {
    loadRequestLimits.mockResolvedValue(null);
    rpc.mockResolvedValue({ data: null, error: { code: "NW016", message: "x" } });
    expect((await send()).error).toMatch(/daily limit of meeting requests/);
  });

  it("does not read the limits for other errors", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "NW003", message: "x" } });
    await send();
    expect(loadRequestLimits).not.toHaveBeenCalled();
  });
});

describe("sendRequest", () => {
  it("requires a signed-in user before anything else", async () => {
    requireUser.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(send()).rejects.toThrow("NEXT_REDIRECT /login");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("sends the request through request_meeting() and shows the Sent list", async () => {
    await expect(send()).rejects.toThrow("NEXT_REDIRECT /requests?result=sent");
    expect(rpc).toHaveBeenCalledWith("request_meeting", { p_to_attendee: TO, p_slot: SLOT, p_message: "Sample hello" });
    expect(revalidatePath).toHaveBeenCalledWith("/requests");
  });

  it("sends a blank message as null", async () => {
    await expect(send({ message: "   " })).rejects.toThrow("NEXT_REDIRECT");
    expect(rpc).toHaveBeenCalledWith("request_meeting", { p_to_attendee: TO, p_slot: SLOT, p_message: null });
  });

  it("never posts a sender: the database derives it from the session", async () => {
    await expect(send({ fromAttendeeId: "someone-else", eventId: "other" })).rejects.toThrow("NEXT_REDIRECT");
    expect(Object.keys(rpc.mock.calls[0]?.[1] ?? {}).sort()).toEqual(["p_message", "p_slot", "p_to_attendee"]);
  });

  it("rejects a message of 301 characters before the database is called", async () => {
    const result = await send({ message: "x".repeat(301) });
    expect(result.error).toBe("Keep the message to 300 characters or fewer.");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("accepts a message of exactly 300 characters", async () => {
    await expect(send({ message: "x".repeat(300) })).rejects.toThrow("NEXT_REDIRECT");
  });

  it.each([
    ["no slot", { slotId: "" }, "Pick a time slot."],
    ["a slot that is not a uuid", { slotId: "09:00" }, "Pick a time slot."],
    ["a person that is not a uuid", { toAttendeeId: "1 or 1=1" }, "That link is not valid. Go back and try again."],
  ])("rejects %s on the server", async (_name, fields, message) => {
    const result = await send(fields);
    expect(result.error).toBe(message);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses an unknown slot", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });
    expect((await send()).error).toBe("We could not find that. Check the code or link and try again.");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses a slot of an event the caller has not joined (NW003)", async () => {
    loadMyAttendances.mockResolvedValue([{ attendeeId: ME, event: { id: "another-event" } }]);
    expect((await send()).error).toBe("You are not allowed to do this.");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses to request yourself", async () => {
    expect((await send({ toAttendeeId: ME })).error).toBe("You cannot request a meeting with yourself.");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("answers with the NW001 message when the slot is taken for either person", async () => {
    loadBusySlotIds.mockImplementation(async (id: string) => (id === TO ? [SLOT] : []));
    expect((await send()).error).toMatch(/already has a meeting/);
    loadBusySlotIds.mockImplementation(async (id: string) => (id === ME ? [SLOT] : []));
    expect((await send()).error).toMatch(/already has a meeting/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("shows the database's answer for group rules, blocks and other events (NW003)", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "NW003", message: "not allowed" } });
    const result = await send();
    expect(result.error).toBe("You are not allowed to do this.");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("explains a request that already exists", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "23505", message: 'duplicate key value violates unique constraint "meeting_requests_pending_key"' } });
    const result = await send();
    expect(result.error).toMatch(/already asked/);
    expect(result.error).not.toMatch(/constraint|meeting_requests/);
  });
});

describe("acceptRequest and declineRequest", () => {
  it("accept calls accept_meeting_request() and shows the table on the list and in the agenda", async () => {
    await expect(acceptRequest({}, form({ requestId: REQUEST }))).rejects.toThrow("NEXT_REDIRECT /requests?result=accepted");
    expect(rpc).toHaveBeenCalledWith("accept_meeting_request", { request_id: REQUEST });
    expect(revalidatePath).toHaveBeenCalledWith("/requests");
    expect(revalidatePath).toHaveBeenCalledWith("/agenda");
  });

  it("accept refuses a request for a slot that has passed (it shows as expired) without calling the database", async () => {
    loadRequestSlotEnd.mockResolvedValue("2020-01-01T00:00:00Z");
    const result = await acceptRequest({}, form({ requestId: REQUEST }));
    expect(result.error).toBe("This request was already answered, cancelled or expired.");
    expect(rpc).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/requests");
  });

  it("decline still works for a request whose slot has passed", async () => {
    loadRequestSlotEnd.mockResolvedValue("2020-01-01T00:00:00Z");
    await expect(declineRequest({}, form({ requestId: REQUEST }))).rejects.toThrow("NEXT_REDIRECT /requests?result=declined");
  });

  it("cancel withdraws the request through cancel_meeting_request()", async () => {
    await expect(cancelRequest({}, form({ requestId: REQUEST }))).rejects.toThrow("NEXT_REDIRECT /requests?result=cancelled");
    expect(rpc).toHaveBeenCalledWith("cancel_meeting_request", { p_request: REQUEST });
  });

  it("decline calls decline_meeting_request()", async () => {
    await expect(declineRequest({}, form({ requestId: REQUEST }))).rejects.toThrow("NEXT_REDIRECT /requests?result=declined");
    expect(rpc).toHaveBeenCalledWith("decline_meeting_request", { p_request: REQUEST });
  });

  it.each([
    ["accept", acceptRequest],
    ["decline", declineRequest],
    ["cancel", cancelRequest],
  ])("%s needs a signed-in user", async (_name, action) => {
    requireUser.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(action({}, form({ requestId: REQUEST }))).rejects.toThrow("NEXT_REDIRECT /login");
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["accept", acceptRequest],
    ["decline", declineRequest],
    ["cancel", cancelRequest],
  ])("%s rejects an id that is not a uuid before the database is called", async (_name, action) => {
    expect((await action({}, form({ requestId: "1 or 1=1" }))).error).toBe("That link is not valid. Go back and try again.");
    expect((await action({}, form({}))).error).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["accept", acceptRequest],
    ["decline", declineRequest],
    ["cancel", cancelRequest],
  ])("%s tells the user an already answered request is closed (NW004) and refreshes the list", async (_name, action) => {
    rpc.mockResolvedValue({ data: null, error: { code: "NW004", message: "no longer pending" } });
    const result = await action({}, form({ requestId: REQUEST }));
    expect(result.error).toBe("This request was already answered, cancelled or expired.");
    expect(revalidatePath).toHaveBeenCalledWith("/requests");
  });

  it("accept explains NW001 (busy) and NW002 (no free table)", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "NW001", message: "busy" } });
    expect((await acceptRequest({}, form({ requestId: REQUEST }))).error).toMatch(/already has a meeting/);
    rpc.mockResolvedValue({ data: null, error: { code: "NW002", message: "no location" } });
    expect((await acceptRequest({}, form({ requestId: REQUEST }))).error).toMatch(/tables are taken/);
  });

  it("never shows raw database messages", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: 'relation "networking.meetings" exploded' } });
    const result = await acceptRequest({}, form({ requestId: REQUEST }));
    expect(result.error).toBe("Something went wrong. Please try again.");
  });
});
