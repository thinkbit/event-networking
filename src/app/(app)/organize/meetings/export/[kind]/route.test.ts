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
  rpc.mockImplementation(async (_fn: string, args: { p_offset: number }) => ({
    data: args.p_offset === 0 ? [attendeeRow] : [],
    error: null,
  }));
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
    expect(rpc).toHaveBeenCalledWith("export_attendees", { p_event: EVENT, p_limit: 1000, p_offset: 0 });
  });

  it("calls the matching RPC for each kind (its first page writes the audit row)", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    for (const [kind, fn] of [
      ["attendees", "export_attendees"],
      ["meetings", "export_meetings"],
      ["feedback", "export_feedback"],
    ] as const) {
      const response = await call(kind);
      expect(response.status).toBe(200);
      await response.text();
      expect(rpc).toHaveBeenLastCalledWith(fn, { p_event: EVENT, p_limit: 1000, p_offset: 0 });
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

// --- NET-08-3: large events, hostile input, errors that never leak -------------------------------

/** An rpc mock that behaves like the Data API: honours p_limit / p_offset and caps a call at `maxRows` rows. */
function pagedRpc(rows: unknown[], maxRows = 1000) {
  return async (_fn: string, args: { p_limit: number; p_offset: number }) => ({
    data: rows.slice(args.p_offset, args.p_offset + Math.min(args.p_limit, maxRows)),
    error: null,
  });
}

const manyAttendees = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    ...attendeeRow,
    name: `Bulk Attendee ${String(i + 1).padStart(5, "0")}`,
    email: `bulk${String(i + 1).padStart(5, "0")}@example.ph`,
  }));

describe("large exports (5,000 attendees)", () => {
  it("reads every page: all 5,000 rows are in the file, none twice", async () => {
    rpc.mockImplementation(pagedRpc(manyAttendees(5000)));
    const response = await call("attendees");
    expect(response.status).toBe(200);
    const lines = (await response.text()).split("\r\n");
    expect(lines.at(-1)).toBe(""); // trailing CRLF
    const dataLines = lines.slice(1, -1);
    expect(dataLines).toHaveLength(5000);
    expect(new Set(dataLines).size).toBe(5000);
    expect(dataLines[0]).toContain("bulk00001@example.ph");
    expect(dataLines[4999]).toContain("bulk05000@example.ph");
  });

  it("asks for the first page (which writes the audit row) exactly once, then continues after the rows it got", async () => {
    rpc.mockImplementation(pagedRpc(manyAttendees(2500)));
    await (await call("attendees")).text();
    const offsets = rpc.mock.calls.map(([, args]) => args.p_offset);
    expect(offsets).toEqual([0, 1000, 2000, 2500]);
    expect(offsets.filter((offset) => offset === 0)).toHaveLength(1);
  });

  it("is not cut short when the API returns fewer rows per call than the page size", async () => {
    rpc.mockImplementation(pagedRpc(manyAttendees(5000), 300));
    const dataLines = (await (await call("attendees")).text()).split("\r\n").slice(1, -1);
    expect(dataLines).toHaveLength(5000);
  });

  it("sends the file as a stream, so a large export is not built in memory first", async () => {
    rpc.mockImplementation(pagedRpc(manyAttendees(3000)));
    const response = await call("attendees");
    expect(response.body).toBeInstanceOf(ReadableStream);
    expect(response.headers.get("content-length")).toBeNull();
    // Reading the first chunk does not need the later pages yet.
    const reader = response.body!.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    expect(rpc.mock.calls.length).toBeLessThan(4);
    await reader.cancel();
  });

  it("refuses with a status code, not a half file, when the first page fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } });
    const response = await call("attendees");
    expect(response.status).toBe(500);
    expect(await response.text()).toBe("The export failed. Please try again.");
    spy.mockRestore();
  });

  it("aborts the download when a later page fails, instead of ending a truncated file as if it were complete", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const rows = manyAttendees(2500);
    rpc.mockImplementation(async (_fn: string, args: { p_limit: number; p_offset: number }) =>
      args.p_offset >= 1000
        ? { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }
        : { data: rows.slice(args.p_offset, args.p_offset + args.p_limit), error: null },
    );
    const response = await call("attendees");
    expect(response.status).toBe(200);
    await expect(response.text()).rejects.toThrow();
    // The log line has the SQLSTATE only, never the database message.
    expect(JSON.stringify(spy.mock.calls)).not.toContain("statement timeout");
    spy.mockRestore();
  });
});

describe("hostile and broken requests", () => {
  it("treats an Origin that is not a URL as cross-site (browsers send `Origin: null` from sandboxed frames)", async () => {
    for (const origin of ["null", "not a url", "chrome-extension://abc"]) {
      const response = await call("attendees", { event: EVENT }, { origin });
      expect(response.status, `origin ${origin}`).toBe(403);
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses a request the browser marks as cross-site even without an Origin header", async () => {
    expect((await call("attendees", { event: EVENT }, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await call("attendees", { event: EVENT }, { "sec-fetch-site": "same-site" })).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
    expect((await call("attendees", { event: EVENT }, { "sec-fetch-site": "same-origin" })).status).toBe(200);
  });

  it("answers a body that is not a form with 400, never a server error", async () => {
    const request = new Request("http://localhost:3000/organize/meetings/export/attendees", {
      method: "POST",
      body: "{not a form",
      headers: { host: "localhost:3000", "content-type": "application/json" },
    });
    const response = await POST(request, { params: Promise.resolve({ kind: "attendees" }) } as Parameters<typeof POST>[1]);
    expect(response.status).toBe(400);
  });

  it("uses only the first value of a repeated event field and still validates it", async () => {
    const body = new FormData();
    body.append("event", "not-a-uuid");
    body.append("event", EVENT);
    const request = new Request("http://localhost:3000/organize/meetings/export/attendees", {
      method: "POST",
      body,
      headers: { host: "localhost:3000" },
    });
    const response = await POST(request, { params: Promise.resolve({ kind: "attendees" }) } as Parameters<typeof POST>[1]);
    expect(response.status).toBe(400);
  });
});

describe("errors never leak internals", () => {
  const LEAKY = 'relation "networking.attendees" does not exist at character 15: select * from networking.attendees';

  it("returns a fixed message when the organizer lookup throws", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    loadOrganizerEvent.mockRejectedValue(new Error(LEAKY));
    const response = await call("attendees");
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).toBe("The export failed. Please try again.");
    expect(text).not.toMatch(/networking|relation|select/i);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("networking.attendees");
    spy.mockRestore();
  });

  it("returns a fixed message when the database error carries SQL and a stack", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: { code: "42P01", message: LEAKY, details: "stack: at Object.<anonymous> (/srv/app.js:1:1)", hint: "x" } });
    const response = await call("meetings");
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).not.toMatch(/networking|relation|select|stack|at Object/i);
    spy.mockRestore();
  });

  it("returns a fixed message when the rows cannot be turned into CSV", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: "not an array", error: null });
    const response = await call("attendees");
    expect(response.status).toBe(500);
    expect(await response.text()).toBe("The export failed. Please try again.");
    spy.mockRestore();
  });

  it("every refusal is plain text with no-store (nothing cacheable, nothing HTML)", async () => {
    getCurrentUser.mockResolvedValue(null);
    for (const response of [await call("messages"), await call("attendees", {}), await call("attendees")]) {
      expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });
});

describe("spreadsheet formulas typed by attendees", () => {
  it("are neutralized in the downloaded file (= + - @)", async () => {
    rpc.mockImplementation(async (_fn: string, args: { p_offset: number }) => ({
      data:
        args.p_offset === 0
          ? [
              { ...attendeeRow, name: '=HYPERLINK("http://evil.example","x")', company: "+639170000000", job_title: "-2+3", group_name: "@SUM(A1)" },
            ]
          : [],
      error: null,
    }));
    const text = await (await call("attendees")).text();
    const row = text.split("\r\n")[1];
    expect(row).toContain(`"'=HYPERLINK(""http://evil.example"",""x"")"`);
    expect(row).toContain(",'+639170000000,");
    expect(row).toContain(",'-2+3,");
    expect(row).toContain(",'@SUM(A1),");
    // No cell of the data row starts with a formula character.
    expect(row).not.toMatch(/(^|,)[=+\-@]/);
  });
});
