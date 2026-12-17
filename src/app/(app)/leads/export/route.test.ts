import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const loadMyAttendances = vi.fn();
const rpc = vi.fn();

vi.mock("@/lib/auth/session", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/lib/attendee/attendance", () => ({ loadMyAttendances: () => loadMyAttendances() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));

import { POST } from "./route";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const OTHER_SPONSOR = "c0000000-0000-4000-8000-000000000010";

function call(fields: Record<string, string> = { event: EVENT }, headers: Record<string, string> = {}) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return POST(new Request("http://localhost:3000/leads/export", { method: "POST", body, headers: { host: "localhost:3000", ...headers } }));
}

const leadRow = { name: "Sample Attendee 03", job_title: null, company: "Sample Retail Corp", met_via: "both", shared_note: null };

beforeEach(() => {
  vi.clearAllMocks();
  getCurrentUser.mockResolvedValue({ id: "user-5", isOrganizer: false });
  loadMyAttendances.mockResolvedValue([
    {
      attendeeId: "c0000000-0000-4000-8000-000000000005",
      event: { id: EVENT, name: "Sample Business Expo 2026", timeZone: "Asia/Manila" },
      profile: { name: "Sample Attendee 05", company: "Sample Cloud Sponsor" },
    },
  ]);
  rpc.mockImplementation(async (_fn: string, args: { p_offset: number }) => ({ data: args.p_offset === 0 ? [leadRow] : [], error: null }));
});

describe("POST /leads/export (a sponsor's own leads)", () => {
  it("downloads the caller's own leads and never sends a sponsor id: the database resolves 'me'", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toMatch(
      /^attachment; filename="sample-business-expo-2026-leads-sample-cloud-sponsor-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    const text = await response.text();
    expect(text).toBe("Name,Job title,Company,How met,Shared note\r\nSample Attendee 03,,Sample Retail Corp,Scanned and met,\r\n");
    expect(rpc).toHaveBeenCalledWith("export_sponsor_leads", { p_event: EVENT, p_sponsor: null, p_limit: 1000, p_offset: 0 });
  });

  it("ignores a sponsor id in the form: nobody can ask for someone else's leads through this route", async () => {
    await (await call({ event: EVENT, sponsor: OTHER_SPONSOR, p_sponsor: OTHER_SPONSOR })).text();
    for (const [, args] of rpc.mock.calls) expect(args).toMatchObject({ p_sponsor: null });
    expect(JSON.stringify(rpc.mock.calls)).not.toContain(OTHER_SPONSOR);
  });

  it("answers 403 for an attendee who is not a sponsor (database NW003 or 22023), without database text", async () => {
    for (const code of ["NW003", "22023"]) {
      rpc.mockResolvedValue({ data: null, error: { code, message: "not allowed" } });
      const response = await call();
      expect(response.status).toBe(403);
      expect(await response.text()).toBe("Only sponsors and exhibitors can download a lead list, and only their own.");
    }
  });

  it("refuses signed-out callers and bad input before the database", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    getCurrentUser.mockResolvedValue({ id: "user-5", isOrganizer: false });
    expect((await call({})).status).toBe(400);
    expect((await call({ event: "nope" })).status).toBe(400);
    expect((await call(undefined, { origin: "null" })).status).toBe(403);
    expect((await call(undefined, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("falls back to a generic file name when the attendance cannot be read, and never leaks an error", async () => {
    loadMyAttendances.mockRejectedValue(new Error("db password=hunter2"));
    const response = await call();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="event-leads-my-\d{4}-\d{2}-\d{2}\.csv"$/);

    getCurrentUser.mockRejectedValue(new Error("boom at /srv/secret.ts"));
    const failed = await call();
    expect(failed.status).toBe(500);
    expect(await failed.text()).toBe("The export failed. Please try again.");
  });

  it("only POST exists", async () => {
    const routeModule = await import("./route");
    expect(Object.keys(routeModule).filter((name) => /^(GET|PUT|PATCH|DELETE)$/.test(name))).toEqual([]);
  });
});
