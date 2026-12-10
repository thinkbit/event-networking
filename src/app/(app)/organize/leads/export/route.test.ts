import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const loadOrganizerEvent = vi.fn();
const rpc = vi.fn();

vi.mock("@/lib/auth/session", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/lib/organizer/events", () => ({ loadOrganizerEvent: (id: string) => loadOrganizerEvent(id) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));

import { POST } from "./route";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const SPONSOR = "c0000000-0000-4000-8000-000000000005";

type Role = "owner" | "admin" | "staff";
const found = (role: Role) => ({
  event: { id: EVENT, name: "Sample Business Expo 2026", timeZone: "Asia/Manila" },
  role,
  orgName: "Sample Events PH",
});

function call(fields: Record<string, string> = { event: EVENT, sponsor: SPONSOR }, headers: Record<string, string> = {}) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return POST(
    new Request("http://localhost:3000/organize/leads/export", { method: "POST", body, headers: { host: "localhost:3000", ...headers } }),
  );
}

const leadRow = {
  name: "Sample Attendee 03",
  job_title: "Procurement Lead",
  company: "Sample Retail Corp",
  met_via: "scanned",
  shared_note: "Interested in sample cloud credits; send the pricing sheet.",
};

const summary = {
  sponsor_id: SPONSOR,
  name: "Sample Attendee 05",
  company: "Sample Cloud Sponsor",
  group_name: "Sponsor",
  leads: 1,
  scanned: 1,
  met: 0,
  shared_notes: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
  getCurrentUser.mockResolvedValue({ id: "user-1", isOrganizer: true });
  loadOrganizerEvent.mockResolvedValue(found("owner"));
  rpc.mockImplementation(async (fn: string, args: { p_offset?: number }) => {
    if (fn === "sponsor_lead_summary") return { data: [summary], error: null };
    return { data: args.p_offset === 0 ? [leadRow] : [], error: null };
  });
});

describe("POST /organize/leads/export", () => {
  it("downloads the sponsor's leads: BOM, header without an email column, the shared note, a safe filename", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toMatch(
      /^attachment; filename="sample-business-expo-2026-leads-sample-cloud-sponsor-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    const bytes = new Uint8Array(await response.clone().arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = await response.text();
    expect(text.split("\r\n")[0]).toBe("Name,Job title,Company,How met,Shared note");
    expect(text).toContain("Sample Attendee 03,Procurement Lead,Sample Retail Corp,Scanned,Interested in sample cloud credits; send the pricing sheet.");
    expect(text).not.toMatch(/@|email/i);
    expect(rpc).toHaveBeenCalledWith("export_sponsor_leads", { p_event: EVENT, p_sponsor: SPONSOR, p_limit: 1000, p_offset: 0 });
  });

  it("allows admins and refuses staff before any data is read", async () => {
    loadOrganizerEvent.mockResolvedValue(found("admin"));
    expect((await call()).status).toBe(200);

    rpc.mockClear();
    loadOrganizerEvent.mockResolvedValue(found("staff"));
    const response = await call();
    expect(response.status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses an event of another organization, signed-out users and non-organizers", async () => {
    loadOrganizerEvent.mockResolvedValue(null);
    expect((await call()).status).toBe(403);
    loadOrganizerEvent.mockResolvedValue(found("owner"));
    getCurrentUser.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    getCurrentUser.mockResolvedValue({ id: "attendee", isOrganizer: false });
    expect((await call()).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects a missing or malformed event or sponsor id before touching anything", async () => {
    expect((await call({ sponsor: SPONSOR })).status).toBe(400);
    expect((await call({ event: EVENT })).status).toBe(400);
    expect((await call({ event: "1 or 1=1", sponsor: SPONSOR })).status).toBe(400);
    expect((await call({ event: EVENT, sponsor: "'; drop table contacts;--" })).status).toBe(400);
    expect(getCurrentUser).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("answers 403 when the database refuses (NW003) and 404 for someone who is not a sponsor (22023)", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "NW003", message: "database says: secret detail" } });
    const refused = await call();
    expect(refused.status).toBe(403);
    expect(await refused.text()).toBe("You are not allowed to export this event.");

    rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "not a sponsor or exhibitor of this event" } });
    const missing = await call();
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe("That sponsor or exhibitor was not found.");
  });

  it("refuses cross-site posts, including Origin: null", async () => {
    expect((await call(undefined, { origin: "https://evil.example.com" })).status).toBe(403);
    expect((await call(undefined, { origin: "null" })).status).toBe(403);
    expect((await call(undefined, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
    expect((await call(undefined, { origin: "http://localhost:3000", "sec-fetch-site": "same-origin" })).status).toBe(200);
  });

  it("pages through a big list: 2,500 leads with the API returning at most 1,000 per call", async () => {
    const calls: number[] = [];
    rpc.mockImplementation(async (fn: string, args: { p_offset: number }) => {
      if (fn === "sponsor_lead_summary") return { data: [summary], error: null };
      calls.push(args.p_offset);
      const rows = Array.from({ length: Math.max(0, Math.min(1000, 2500 - args.p_offset)) }, (_, i) => ({
        ...leadRow,
        name: `Sample Lead ${args.p_offset + i + 1}`,
        shared_note: null,
      }));
      return { data: rows, error: null };
    });
    const text = await (await call()).text();
    expect(text.split("\r\n").filter(Boolean)).toHaveLength(1 + 2500);
    expect(calls).toEqual([0, 1000, 2000, 2500]);
  });

  it("a page that fails mid-way makes the download fail instead of ending as a complete-looking file", async () => {
    rpc.mockImplementation(async (fn: string, args: { p_offset: number }) => {
      if (fn === "sponsor_lead_summary") return { data: [summary], error: null };
      if (args.p_offset === 0) return { data: Array.from({ length: 1000 }, () => leadRow), error: null };
      return { data: null, error: { code: "57014", message: "SELECT secret FROM somewhere" } };
    });
    const response = await call();
    expect(response.status).toBe(200);
    await expect(response.text()).rejects.toThrow("The export failed. Please try again.");
  });

  it("never leaks internals: a thrown error is a fixed 500", async () => {
    loadOrganizerEvent.mockRejectedValue(new Error("password=hunter2 at /srv/app/secret.ts"));
    const response = await call();
    expect(response.status).toBe(500);
    expect(await response.text()).toBe("The export failed. Please try again.");
  });

  it("uses a generic file name when the sponsor list cannot be read (the export itself worked)", async () => {
    rpc.mockImplementation(async (fn: string, args: { p_offset: number }) =>
      fn === "sponsor_lead_summary" ? { data: null, error: { code: "XX000" } } : { data: args.p_offset === 0 ? [leadRow] : [], error: null },
    );
    const response = await call();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toMatch(/-leads-sponsor-\d{4}-\d{2}-\d{2}\.csv"$/);
  });

  it("only POST exists (a link or a prefetch must not write an audit row)", async () => {
    const routeModule = await import("./route");
    expect(Object.keys(routeModule).filter((name) => /^(GET|PUT|PATCH|DELETE)$/.test(name))).toEqual([]);
  });
});
