import { beforeEach, describe, expect, it, vi } from "vitest";

const requireOrganizer = vi.fn();
const revalidatePath = vi.fn();
const rpc = vi.fn();

vi.mock("@/lib/auth/session", () => ({ requireOrganizer: () => requireOrganizer() }));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => revalidatePath(path) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));

import { markMeetingOutcome } from "./actions";

const MEETING = "10000000-0000-4000-8000-000000000001";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  requireOrganizer.mockResolvedValue({ id: "user-1", isOrganizer: true });
  rpc.mockResolvedValue({ data: "held", error: null });
});

describe("markMeetingOutcome (server action)", () => {
  it("checks the organizer role first: a non-organizer never reaches the database", async () => {
    requireOrganizer.mockRejectedValue(new Error("NEXT_REDIRECT /forbidden"));
    await expect(markMeetingOutcome(null, form({ meetingId: MEETING, status: "held" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("checks the role before it even looks at the input", async () => {
    requireOrganizer.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(markMeetingOutcome(null, form({}))).rejects.toThrow("NEXT_REDIRECT");
    expect(requireOrganizer).toHaveBeenCalledTimes(1);
  });

  it("marks a meeting held and refreshes the meetings table and the dashboard", async () => {
    const result = await markMeetingOutcome(null, form({ meetingId: MEETING, status: "held" }));
    expect(result).toEqual({ ok: true, message: "Marked as held." });
    expect(rpc).toHaveBeenCalledWith("mark_meeting_outcome", { p_meeting: MEETING, p_status: "held" });
    expect(revalidatePath).toHaveBeenCalledWith("/organize/meetings");
    expect(revalidatePath).toHaveBeenCalledWith("/organize");
  });

  it("marks a no-show", async () => {
    const result = await markMeetingOutcome(null, form({ meetingId: MEETING, status: "no_show" }));
    expect(result).toEqual({ ok: true, message: "Marked as a no-show." });
    expect(rpc).toHaveBeenCalledWith("mark_meeting_outcome", { p_meeting: MEETING, p_status: "no_show" });
  });

  it.each([
    ["a status that is not an outcome", { meetingId: MEETING, status: "scheduled" }],
    ["cancelled (cannot be set by hand)", { meetingId: MEETING, status: "cancelled" }],
    ["an SQL-looking status", { meetingId: MEETING, status: "held'; drop table meetings;--" }],
    ["a status with different case", { meetingId: MEETING, status: "HELD" }],
    ["a meeting id that is not a uuid", { meetingId: "1 or 1=1", status: "held" }],
    ["no meeting id", { status: "held" }],
    ["no status", { meetingId: MEETING }],
    ["nothing at all", {}],
  ])("rejects %s on the server, before any database call", async (_name, fields) => {
    const result = await markMeetingOutcome(null, form(fields));
    expect(result).toEqual({ ok: false, message: "That meeting or outcome is not valid." });
    expect(rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("ignores extra fields (nobody can smuggle in an organization or event id)", async () => {
    await markMeetingOutcome(null, form({ meetingId: MEETING, status: "held", eventId: "x", orgId: "y", p_event: "z" }));
    expect(rpc).toHaveBeenCalledWith("mark_meeting_outcome", { p_meeting: MEETING, p_status: "held" });
  });

  it("tells the organizer a refusal is a refusal (another organization's meeting, or an attendee)", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "NW003", message: "not allowed" } });
    const result = await markMeetingOutcome(null, form({ meetingId: MEETING, status: "held" }));
    expect(result).toEqual({ ok: false, message: "You are not allowed to do this." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("explains a cancelled meeting in its own words", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "NW004", message: "meeting is cancelled" } });
    const result = await markMeetingOutcome(null, form({ meetingId: MEETING, status: "no_show" }));
    expect(result).toEqual({ ok: false, message: "This meeting was cancelled, so it cannot be marked." });
  });

  it("never shows SQL, constraint names or stack traces", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: {
        code: "23514",
        message: 'new row for relation "meetings" violates check constraint "meetings_status_check"',
        details: "Failing row contains (…)",
        hint: "at Object.<anonymous> (/srv/app/node_modules/x.js:1:1)",
      },
    });
    const result = await markMeetingOutcome(null, form({ meetingId: MEETING, status: "held" }));
    expect(result?.ok).toBe(false);
    expect(result?.message).toBe("Something went wrong. Please try again.");
    expect(result?.message).not.toMatch(/relation|constraint|row|at Object|node_modules/i);
  });

  it("returns a message, not an exception, when the database call throws", async () => {
    // A thrown network error must not escape as an unhandled server error with its text.
    rpc.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:5432 (user "postgres")'));
    const result = await markMeetingOutcome(null, form({ meetingId: MEETING, status: "held" }));
    expect(result).toEqual({ ok: false, message: "Something went wrong. Please try again." });
  });
});
