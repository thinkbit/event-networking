import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * NET-06-3 security checks of this module's server actions: authorization first, zod before the
 * database, only the RPCs (never a table write), nothing posted beyond the documented fields, and
 * errors that show errors.ts messages only.
 */
const requireUser = vi.fn();
const revalidatePath = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT ${url}`);
});
const rpc = vi.fn();
const createClient = vi.fn();
const fromTables: string[] = [];
const maybeSingle = vi.fn();
const loadMyAttendances = vi.fn();
const loadBusySlotIds = vi.fn();
const loadRequestSlotEnd = vi.fn();

vi.mock("@/lib/auth/session", () => ({ requireUser: () => requireUser() }));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => revalidatePath(path) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url) }));
vi.mock("@/lib/attendee/attendance", () => ({ loadMyAttendances: () => loadMyAttendances() }));
vi.mock("@/lib/meetings/requests", () => ({
  loadBusySlotIds: (id: string) => loadBusySlotIds(id),
  loadRequestSlotEnd: (id: string) => loadRequestSlotEnd(id),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    createClient();
    return {
      rpc,
      // Reads are allowed; a table WRITE would call insert/update/upsert/delete, which do not exist here.
      from: (table: string) => {
        fromTables.push(table);
        return { select: () => ({ eq: () => ({ maybeSingle }) }) };
      },
    };
  },
}));

import { cancelMeeting, proposeNewTime } from "../agenda/actions";
import { acceptRequest, cancelRequest, declineRequest, sendRequest } from "./actions";
import { NETWORKING_ERRORS } from "@/lib/domain/errors";
import { isAdminRoute, isOrganizerRoute, isPublicRoute } from "@/lib/routes";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const ME = "c0000000-0000-4000-8000-000000000001";
const TO = "c0000000-0000-4000-8000-000000000004";
const SLOT = "10000000-0000-4000-8000-000000000001";
const REQUEST = "92000000-0000-4000-8000-000000000002";
const MEETING = "20000000-0000-4000-8000-000000000001";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

type Action = (prev: { error?: string }, data: FormData) => Promise<{ error?: string }>;

/** Every action of the module with valid input, the RPC it must call and exactly the arguments it may send. */
const ACTIONS: Array<{ name: string; action: Action; fields: Record<string, string>; rpc: string; args: Record<string, unknown> }> = [
  { name: "sendRequest", action: sendRequest, fields: { toAttendeeId: TO, slotId: SLOT, message: "Sample hello" }, rpc: "request_meeting", args: { p_to_attendee: TO, p_slot: SLOT, p_message: "Sample hello" } },
  { name: "acceptRequest", action: acceptRequest, fields: { requestId: REQUEST }, rpc: "accept_meeting_request", args: { request_id: REQUEST } },
  { name: "declineRequest", action: declineRequest, fields: { requestId: REQUEST }, rpc: "decline_meeting_request", args: { p_request: REQUEST } },
  { name: "cancelRequest", action: cancelRequest, fields: { requestId: REQUEST }, rpc: "cancel_meeting_request", args: { p_request: REQUEST } },
  { name: "cancelMeeting", action: cancelMeeting, fields: { meetingId: MEETING }, rpc: "cancel_meeting", args: { p_meeting: MEETING } },
  { name: "proposeNewTime", action: proposeNewTime, fields: { meetingId: MEETING, slotId: SLOT, message: "Sample new time" }, rpc: "propose_new_time", args: { p_meeting: MEETING, p_slot: SLOT, p_message: "Sample new time" } },
];

/** Fields an attacker may add to the posted form. None may ever reach the database. */
const FORGED = {
  fromAttendeeId: "c0000000-0000-4000-8000-000000000006",
  attendeeId: "c0000000-0000-4000-8000-000000000006",
  userId: "b0000000-0000-4000-8000-000000000001",
  locationId: "91000000-0000-4000-8000-000000000004",
  location_id: "91000000-0000-4000-8000-000000000004",
  status: "accepted",
  eventId: "e0000000-0000-4000-8000-000000000002",
  reschedulesMeetingId: MEETING,
};

beforeEach(() => {
  vi.clearAllMocks();
  fromTables.length = 0;
  requireUser.mockResolvedValue({ id: "user-1" });
  maybeSingle.mockResolvedValue({ data: { event_id: EVENT }, error: null });
  loadMyAttendances.mockResolvedValue([{ attendeeId: ME, event: { id: EVENT } }]);
  loadBusySlotIds.mockResolvedValue([]);
  loadRequestSlotEnd.mockResolvedValue("2999-01-01T00:00:00Z");
  rpc.mockResolvedValue({ data: "new-id", error: null });
});

describe.each(ACTIONS)("$name", ({ action, fields, rpc: rpcName, args }) => {
  it("is not reachable without a session: nothing is read or written", async () => {
    requireUser.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(action({}, form(fields))).rejects.toThrow("NEXT_REDIRECT /login");
    expect(createClient).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(maybeSingle).not.toHaveBeenCalled();
  });

  it("checks the session before it looks at the input", async () => {
    requireUser.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(action({}, form({ requestId: "not a uuid", meetingId: "nope", toAttendeeId: "x" }))).rejects.toThrow("NEXT_REDIRECT /login");
  });

  it("changes data only through its database function, with exactly the documented arguments", async () => {
    await expect(action({}, form(fields))).rejects.toThrow("NEXT_REDIRECT");
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith(rpcName, args);
    // Only slot lookups (a read) may touch a table; no insert, update or delete exists on the mock.
    expect(fromTables.every((table) => table === "slots")).toBe(true);
  });

  it("ignores forged fields: a sender, a location, a status, an event or a link posted with the form", async () => {
    await expect(action({}, form({ ...fields, ...FORGED }))).rejects.toThrow("NEXT_REDIRECT");
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith(rpcName, args);
    const sent = JSON.stringify(rpc.mock.calls[0]);
    for (const value of Object.values(FORGED)) {
      if (!Object.values(args).includes(value)) expect(sent).not.toContain(value);
    }
  });

  it.each(["", "   ", "1 or 1=1", "'; drop table networking.meetings; --", "<script>alert(1)</script>", "00000000", "x".repeat(2000)])(
    "rejects the id %j before the database is called",
    async (bad) => {
      const broken = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, /Id$/.test(key) && key !== "message" ? bad : value]));
      const result = await action({}, form(broken));
      expect(result.error).toBeTruthy();
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it("rejects an empty form", async () => {
    expect((await action({}, form({}))).error).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each(Object.keys(NETWORKING_ERRORS) as Array<keyof typeof NETWORKING_ERRORS>)("shows the errors.ts message for %s", async (code) => {
    rpc.mockResolvedValue({ data: null, error: { code, message: "raw database text that must not be shown" } });
    const result = await action({}, form(fields));
    expect(result.error).toBe(NETWORKING_ERRORS[code]);
  });

  it.each([
    { code: "XX000", message: 'relation "networking.meetings" does not exist' },
    { code: "42P01", message: "stack: at Object.query (/app/node_modules/pg/lib/client.js:1:1)" },
    { code: "PGRST301", message: "JWT expired", details: "secret" },
    { code: "40P01", message: "deadlock detected" },
    { code: "23505", message: 'duplicate key value violates unique constraint "meetings_location_slot_key"', details: "Key (slot_id, location_id)=(…) already exists." },
    { code: "23503", message: 'insert or update on table "meeting_requests" violates foreign key constraint "meeting_requests_slot_fkey"' },
    { message: "FetchError: connect ECONNREFUSED 10.0.0.5:5432" },
  ])("never shows database text: %j", async (error) => {
    rpc.mockResolvedValue({ data: null, error });
    const result = await action({}, form(fields));
    expect(result.error).toBeTruthy();
    const shown = result.error ?? "";
    for (const leak of [error.message, "relation", "constraint", "networking.", "stack", "node_modules", "ECONNREFUSED", "10.0.0.5", "secret", "JWT", "deadlock", "Key ("]) {
      expect(shown).not.toContain(leak);
    }
  });
});

describe("what a failed answer does not do", () => {
  it("accept refuses a request for a slot that is over without calling the database", async () => {
    loadRequestSlotEnd.mockResolvedValue("2020-01-01T00:00:00Z");
    expect((await acceptRequest({}, form({ requestId: REQUEST }))).error).toBe(NETWORKING_ERRORS.NW004);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("send never reaches the database when the sender cannot be placed in the slot's event", async () => {
    loadMyAttendances.mockResolvedValue([{ attendeeId: ME, event: { id: "e0000000-0000-4000-8000-000000000002" } }]);
    expect((await sendRequest({}, form(ACTIONS[0].fields))).error).toBe(NETWORKING_ERRORS.NW003);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("send refuses an unknown slot with the NW005 message and no database write", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });
    expect((await sendRequest({}, form(ACTIONS[0].fields))).error).toBe(NETWORKING_ERRORS.NW005);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("send does not leak the text of a failed slot lookup", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { code: "XX000", message: 'permission denied for table "slots"' } });
    const result = await sendRequest({}, form(ACTIONS[0].fields));
    expect(result.error).toBe("Something went wrong. Please try again.");
  });

  it("send does not post the same message twice when the message is only spaces: it is stored as nothing", async () => {
    await expect(sendRequest({}, form({ ...ACTIONS[0].fields, message: " \n\t " }))).rejects.toThrow("NEXT_REDIRECT");
    expect(rpc).toHaveBeenCalledWith("request_meeting", { p_to_attendee: TO, p_slot: SLOT, p_message: null });
  });
});

describe("the ?result= banner is read with noticeFor() on both pages", () => {
  // The pages are async server components that need a session and a database, so the source is
  // checked: a plain NOTICES[key] lookup answers for "__proto__" (an object React cannot render).
  const root = join(__dirname, "..");
  it.each([
    ["requests/page.tsx", "requests"],
    ["agenda/page.tsx", "agenda"],
  ])("%s", (file) => {
    const source = readFileSync(join(root, file), "utf8");
    expect(source).toContain("noticeFor(NOTICES,");
    expect(source).not.toMatch(/NOTICES\[/);
  });
});

describe("the module's pages are behind sign-in", () => {
  it.each(["/requests", "/requests?to=c0000000-0000-4000-8000-000000000004", "/agenda", `/agenda/${MEETING}/reschedule`])("%s is not a public route", (path) => {
    expect(isPublicRoute(path.split("?")[0])).toBe(false);
    expect(isAdminRoute(path)).toBe(false);
    expect(isOrganizerRoute(path)).toBe(false);
  });

  it("every action of the module signs the user in first, and the pages read through requireUser()", () => {
    // /requests and /agenda read through getActiveAttendance(), which needs requireUser(); the actions call it themselves.
    expect(readFileSync(join(__dirname, "../../../lib/attendee/attendance.ts"), "utf8")).toContain("await requireUser()");
    for (const file of ["requests/actions.ts", "agenda/actions.ts"]) {
      const actions = readFileSync(join(__dirname, "..", file), "utf8").split(/\nexport async function /).slice(1);
      expect(actions.length, file).toBeGreaterThan(0);
      // answer() is the shared helper behind accept, decline and cancel, and it calls requireUser() first.
      for (const body of actions) expect(/await requireUser\(\)|return answer\(/.test(body), `${file}: ${body.slice(0, 40)}`).toBe(true);
    }
    const answer = readFileSync(join(__dirname, "actions.ts"), "utf8").match(/async function answer\([\s\S]*?\n}\n/)?.[0] ?? "";
    expect(answer.indexOf("await requireUser()")).toBeGreaterThan(-1);
    expect(answer.indexOf("await requireUser()")).toBeLessThan(answer.indexOf("createClient"));
  });
});
