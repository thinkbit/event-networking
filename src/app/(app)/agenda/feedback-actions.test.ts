import { beforeEach, describe, expect, it, vi } from "vitest";

const requireUser = vi.fn();
const revalidatePath = vi.fn();
const rpc = vi.fn();

vi.mock("@/lib/auth/session", () => ({ requireUser: () => requireUser() }));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => revalidatePath(path) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));

import { saveMeetingFeedback, setMeetingHappened } from "./feedback-actions";

const MEETING = "20000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.clearAllMocks();
  requireUser.mockResolvedValue({ id: "user-1" });
  rpc.mockResolvedValue({ data: null, error: null });
});

describe("saveMeetingFeedback", () => {
  const save = (fields: Partial<{ meetingId: string; useful: string; note: string }> = {}) =>
    saveMeetingFeedback({ meetingId: MEETING, useful: "yes", note: "  Good intro.  ", ...fields });

  it("requires a signed-in user before anything else", async () => {
    requireUser.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(save()).rejects.toThrow("NEXT_REDIRECT /login");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("saves through save_meeting_feedback() with the cleaned note and refreshes the agenda", async () => {
    expect(await save()).toEqual({ ok: true, useful: true, note: "Good intro." });
    expect(rpc).toHaveBeenCalledWith("save_meeting_feedback", { p_meeting: MEETING, p_useful: true, p_note: "Good intro." });
    expect(revalidatePath).toHaveBeenCalledWith("/agenda");
  });

  it("sends no note at all as null, and Not useful as false", async () => {
    expect(await save({ useful: "no", note: "   " })).toEqual({ ok: true, useful: false, note: null });
    expect(rpc).toHaveBeenCalledWith("save_meeting_feedback", { p_meeting: MEETING, p_useful: false, p_note: null });
  });

  it.each([
    ["no answer", { useful: "" }, "Choose Useful or Not useful."],
    ["an answer that is neither", { useful: "maybe" }, "Choose Useful or Not useful."],
    ["a note over 1,000 characters", { note: "x".repeat(1001) }, "Notes can be up to 1,000 characters."],
    ["an id that is not a uuid", { meetingId: "1 or 1=1" }, "We could not tell which meeting this is."],
  ])("rejects %s before the database is called", async (_name, fields, message) => {
    expect(await save(fields)).toEqual({ ok: false, error: message });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("says when the meeting has not ended, was cancelled, or is not the caller's", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "NW016", message: "x" } });
    expect(await save()).toEqual({ ok: false, error: expect.stringMatching(/has not ended yet/) });
    rpc.mockResolvedValue({ data: null, error: { code: "NW004", message: "x" } });
    expect(await save()).toEqual({ ok: false, error: expect.stringMatching(/cancelled/) });
    rpc.mockResolvedValue({ data: null, error: { code: "NW003", message: "x" } });
    expect(await save()).toEqual({ ok: false, error: expect.stringMatching(/took part in/) });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("never shows raw database messages", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: 'relation "networking.meeting_feedback" exploded' } });
    expect(await save()).toEqual({ ok: false, error: "Something went wrong. Please try again." });
  });
});

describe("setMeetingHappened", () => {
  it("requires a signed-in user before anything else", async () => {
    requireUser.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(setMeetingHappened({ meetingId: MEETING, happened: "yes" })).rejects.toThrow("NEXT_REDIRECT /login");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("calls set_meeting_happened() and returns the status the database decided", async () => {
    rpc.mockResolvedValue({ data: "held", error: null });
    expect(await setMeetingHappened({ meetingId: MEETING, happened: "yes" })).toEqual({ ok: true, happened: true, status: "held" });
    expect(rpc).toHaveBeenCalledWith("set_meeting_happened", { p_meeting: MEETING, p_happened: true });
    expect(revalidatePath).toHaveBeenCalledWith("/agenda");
    expect(revalidatePath).toHaveBeenCalledWith("/contacts");
  });

  it("returns the real status when an organizer's mark stands (the answer was yes, the status no_show)", async () => {
    rpc.mockResolvedValue({ data: "no_show", error: null });
    expect(await setMeetingHappened({ meetingId: MEETING, happened: "yes" })).toEqual({ ok: true, happened: true, status: "no_show" });
  });

  it.each([
    ["no answer", { meetingId: MEETING, happened: "" }],
    ["an answer that is neither", { meetingId: MEETING, happened: "maybe" }],
    ["an id that is not a uuid", { meetingId: "x", happened: "yes" }],
  ])("rejects %s before the database is called", async (_name, input) => {
    expect((await setMeetingHappened(input)).ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("explains database refusals in words", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "NW016", message: "x" } });
    expect(await setMeetingHappened({ meetingId: MEETING, happened: "no" })).toEqual({ ok: false, error: expect.stringMatching(/has not ended yet/) });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
