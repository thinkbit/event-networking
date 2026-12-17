import { beforeEach, describe, expect, it, vi } from "vitest";

const requireUser = vi.fn();
const revalidatePath = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT ${url}`);
});
const rpc = vi.fn();

vi.mock("@/lib/auth/session", () => ({ requireUser: () => requireUser() }));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => revalidatePath(path) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));

import { cancelMeeting, proposeNewTime } from "./actions";

const MEETING = "20000000-0000-4000-8000-000000000001";
const SLOT = "10000000-0000-4000-8000-000000000002";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  requireUser.mockResolvedValue({ id: "user-1" });
  rpc.mockResolvedValue({ data: null, error: null });
});

describe("cancelMeeting", () => {
  it("requires a signed-in user before anything else", async () => {
    requireUser.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(cancelMeeting({}, form({ meetingId: MEETING }))).rejects.toThrow("NEXT_REDIRECT /login");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("cancels through cancel_meeting() and refreshes the agenda and the requests", async () => {
    await expect(cancelMeeting({}, form({ meetingId: MEETING }))).rejects.toThrow("NEXT_REDIRECT /agenda?result=cancelled");
    expect(rpc).toHaveBeenCalledWith("cancel_meeting", { p_meeting: MEETING });
    expect(revalidatePath).toHaveBeenCalledWith("/agenda");
    expect(revalidatePath).toHaveBeenCalledWith("/requests");
  });

  it.each([["an id that is not a uuid", { meetingId: "1 or 1=1" }], ["no id", {}]])("rejects %s before the database is called", async (_name, fields) => {
    expect((await cancelMeeting({}, form(fields))).error).toBe("That link is not valid. Go back and try again.");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("tells the user who is not allowed (NW003) and when it is already cancelled (NW004)", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "NW003", message: "no" } });
    expect((await cancelMeeting({}, form({ meetingId: MEETING }))).error).toBe("You are not allowed to do this.");
    rpc.mockResolvedValue({ data: null, error: { code: "NW004", message: "no" } });
    expect((await cancelMeeting({}, form({ meetingId: MEETING }))).error).toBe("This request was already answered, cancelled or expired.");
    expect(revalidatePath).toHaveBeenCalledWith("/agenda");
  });

  it("never shows raw database messages", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: 'relation "networking.meetings" exploded' } });
    expect((await cancelMeeting({}, form({ meetingId: MEETING }))).error).toBe("Something went wrong. Please try again.");
  });
});

describe("proposeNewTime", () => {
  const propose = (fields: Record<string, string> = {}) => proposeNewTime({}, form({ meetingId: MEETING, slotId: SLOT, message: "Sample: later?", ...fields }));

  it("requires a signed-in user before anything else", async () => {
    requireUser.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(propose()).rejects.toThrow("NEXT_REDIRECT /login");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("proposes through propose_new_time() and shows the Sent list", async () => {
    await expect(propose()).rejects.toThrow("NEXT_REDIRECT /requests?result=proposed");
    expect(rpc).toHaveBeenCalledWith("propose_new_time", { p_meeting: MEETING, p_slot: SLOT, p_message: "Sample: later?" });
    expect(revalidatePath).toHaveBeenCalledWith("/requests");
  });

  it("sends a blank message as null and never posts a sender or a recipient", async () => {
    await expect(propose({ message: "  ", toAttendeeId: "x", fromAttendeeId: "y" })).rejects.toThrow("NEXT_REDIRECT");
    expect(rpc).toHaveBeenCalledWith("propose_new_time", { p_meeting: MEETING, p_slot: SLOT, p_message: null });
  });

  it("rejects a 301-character message and accepts exactly 300", async () => {
    expect((await propose({ message: "x".repeat(301) })).error).toBe("Keep the message to 300 characters or fewer.");
    expect(rpc).not.toHaveBeenCalled();
    await expect(propose({ message: "x".repeat(300) })).rejects.toThrow("NEXT_REDIRECT");
  });

  it.each([
    ["no slot", { slotId: "" }, "Pick a time slot."],
    ["a slot that is not a uuid", { slotId: "11:00" }, "Pick a time slot."],
    ["a meeting that is not a uuid", { meetingId: "1 or 1=1" }, "That link is not valid. Go back and try again."],
  ])("rejects %s on the server", async (_name, fields, message) => {
    expect((await propose(fields)).error).toBe(message);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("explains the database's refusals (cancelled meeting, blocked pair, closed event, unavailable slot)", async () => {
    for (const [code, expected] of [
      ["NW004", /already answered, cancelled or expired/],
      ["NW003", /not allowed/],
      ["NW006", /not open/],
      ["NW005", /could not find/],
      ["22023", /not valid/],
    ] as const) {
      rpc.mockResolvedValue({ data: null, error: { code, message: "x" } });
      expect((await propose()).error).toMatch(expected);
    }
    expect(redirect).not.toHaveBeenCalled();
  });
});
