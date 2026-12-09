import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const loadOrganizerEvent = vi.fn();
const rpc = vi.fn();

vi.mock("@/lib/auth/session", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/lib/organizer/events", () => ({ loadOrganizerEvent: (id: string) => loadOrganizerEvent(id) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));

import { POST } from "./route";

const EVENT = "e0000000-0000-4000-8000-000000000001";

type Role = "owner" | "admin" | "staff";
const found = (role: Role) => ({
  event: { id: EVENT, name: "Sample Business Expo 2026", timeZone: "Asia/Manila" },
  role,
  orgName: "Sample Events PH",
});

function call(kind: string, fields: Record<string, string> = { event: EVENT }, headers: Record<string, string> = {}) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  const request = new Request("http://localhost:3000/organize/meetings/export/" + kind, {
    method: "POST",
    body,
    headers: { host: "localhost:3000", ...headers },
  });
  return POST(request, { params: Promise.resolve({ kind }) } as Parameters<typeof POST>[1]);
}

const attendeeRow = {
  name: "Sample Attendee 01",
  email: "attendee01@example.ph",
  company: "Sample Retail Corp",
  job_title: "Procurement Lead",
  group_name: "Buyer",
  status: "joined",
  visibility: "everyone",
  joined_at: "2026-12-09T16:30:00+00:00",
  time_zone: "Asia/Manila",
};

beforeEach(() => {
  vi.clearAllMocks();
  getCurrentUser.mockResolvedValue({ id: "user-1", isOrganizer: true });
  loadOrganizerEvent.mockResolvedValue(found("owner"));
  rpc.mockResolvedValue({ data: [attendeeRow], error: null });
});

describe("POST /organize/meetings/export/[kind]", () => {
  it("downloads a CSV with a BOM, the header row, the event time zone and a safe filename", async () => {
    const response = await call("attendees");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toMatch(
      /^attachment; filename="sample-business-expo-2026-attendees-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    // Response.text() drops a leading BOM, so check the raw bytes: EF BB BF.
    const bytes = new Uint8Array(await response.clone().arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = await response.text();
    expect(text.startsWith("Name,Email,Company")).toBe(true);
    expect(text).toContain("Joined at (Asia/Manila)");
    expect(text).toContain("Sample Attendee 01,attendee01@example.ph");
    expect(text).toContain("2026-12-10 00:30,Asia/Manila");
    expect(rpc).toHaveBeenCalledWith("export_attendees", { p_event: EVENT });
  });

  it("calls the matching RPC for each kind (each RPC writes the audit row)", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    for (const [kind, fn] of [
      ["attendees", "export_attendees"],
      ["meetings", "export_meetings"],
      ["feedback", "export_feedback"],
    ] as const) {
      const response = await call(kind);
      expect(response.status).toBe(200);
      expect(rpc).toHaveBeenLastCalledWith(fn, { p_event: EVENT });
    }
    expect(rpc).toHaveBeenCalledTimes(3);
  });

  it("still writes the header row (with the time zone) when there is nothing to export", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const text = await (await call("feedback")).text();
    expect(text).toBe(
      "Meeting ID,Day,Start (Asia/Manila),Time zone,Location,Meeting status,Attendee,Attendee email,Other attendee,Useful,Happened,Note,Submitted at (Asia/Manila)\r\n",
    );
  });

  it("allows admins and refuses staff before any data is read", async () => {
    loadOrganizerEvent.mockResolvedValue(found("admin"));
    expect((await call("meetings")).status).toBe(200);

    rpc.mockClear();
    loadOrganizerEvent.mockResolvedValue(found("staff"));
    const response = await call("meetings");
    expect(response.status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses an event of another organization (not found for this caller)", async () => {
    loadOrganizerEvent.mockResolvedValue(null);
    expect((await call("attendees")).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses signed-out users and non-organizers", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await call("attendees")).status).toBe(401);
    getCurrentUser.mockResolvedValue({ id: "attendee", isOrganizer: false });
    expect((await call("attendees")).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects unknown exports: messages and contacts cannot be exported", async () => {
    expect((await call("messages")).status).toBe(404);
    expect((await call("contacts")).status).toBe(404);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects a missing or malformed event id", async () => {
    expect((await call("attendees", {})).status).toBe(400);
    expect((await call("attendees", { event: "1; drop table events" })).status).toBe(400);
    expect(loadOrganizerEvent).not.toHaveBeenCalled();
  });

  it("rejects cross-site posts", async () => {
    const response = await call("attendees", { event: EVENT }, { origin: "https://evil.example.com" });
    expect(response.status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
    expect((await call("attendees", { event: EVENT }, { origin: "http://localhost:3000" })).status).toBe(200);
  });

  it("maps a database refusal to 403 and any other failure to a generic 500", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "NW003", message: "not allowed" } });
    expect((await call("attendees")).status).toBe(403);

    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "secret internal detail" } });
    const response = await call("attendees");
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("secret");
    spy.mockRestore();
  });
});
