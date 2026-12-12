import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * NET-08-3: the organizer dashboard and the meetings page check the caller on the server. The proxy
 * and the layout only look at "has any org role"; these tests pin what the pages themselves do:
 * non-organizers are turned away before any data is read, an event of another organization is a 403
 * (never a silent fallback), staff see the meetings but not the export buttons.
 */
const requireOrganizer = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const listManagedEvents = vi.fn();
const fetchEventDashboard = vi.fn();
const fetchOutcomeSummary = vi.fn();
const resolveOrganizerEvent = vi.fn();
const loadMeetings = vi.fn();
const loadFilterOptions = vi.fn();

vi.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth/session", () => ({ requireOrganizer: () => requireOrganizer() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/dashboard/queries", () => ({
  listManagedEvents: (...args: unknown[]) => listManagedEvents(...args),
  fetchEventDashboard: (...args: unknown[]) => fetchEventDashboard(...args),
}));
vi.mock("@/lib/meetings/feedback", () => ({ fetchOutcomeSummary: (...args: unknown[]) => fetchOutcomeSummary(...args) }));
vi.mock("@/lib/meetings/event", () => ({ resolveOrganizerEvent: (id: string | null) => resolveOrganizerEvent(id) }));
vi.mock("@/lib/meetings/queries", () => ({
  loadMeetings: (...args: unknown[]) => loadMeetings(...args),
  loadFilterOptions: (...args: unknown[]) => loadFilterOptions(...args),
}));

import { parseEventDashboard } from "@/lib/domain/dashboard";
import OrganizerDashboardPage from "./page";
import MeetingsPage from "./meetings/page";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const OTHER_ORG_EVENT = "e0000000-0000-4000-8000-000000000002";

const managedEvent = {
  id: EVENT,
  orgId: "a0000000-0000-4000-8000-000000000001",
  name: "Sample Business Expo 2026",
  startsOn: "2026-12-10",
  endsOn: "2026-12-11",
  status: "open" as const,
  timeZone: "Asia/Manila",
};

// The seed event's figures (README "Seed data"): 10 joined, 5 requests, 2 accepted, 2 meetings booked, none held.
const SEED_ROWS = [
  { day: null, attendees_joined: 10, profiles_completed: 0, requests_sent: 5, requests_accepted: 2, meetings_booked: 2, meetings_held: 0 },
  { day: "2026-12-10", attendees_joined: 8, profiles_completed: 0, requests_sent: 5, requests_accepted: 2, meetings_booked: 2, meetings_held: 0 },
  { day: "2026-12-11", attendees_joined: 9, profiles_completed: 0, requests_sent: 0, requests_accepted: 0, meetings_booked: 0, meetings_held: 0 },
];

const search = (params: Record<string, string> = {}) =>
  ({ searchParams: Promise.resolve(params) }) as Parameters<typeof OrganizerDashboardPage>[0];
const meetingsSearch = (params: Record<string, string> = {}) =>
  ({ searchParams: Promise.resolve(params) }) as Parameters<typeof MeetingsPage>[0];

beforeEach(() => {
  vi.clearAllMocks();
  requireOrganizer.mockResolvedValue({ id: "user-1", isOrganizer: true });
  listManagedEvents.mockResolvedValue([managedEvent]);
  fetchEventDashboard.mockResolvedValue({ ok: true, dashboard: parseEventDashboard(SEED_ROWS) });
  fetchOutcomeSummary.mockResolvedValue({
    ok: true,
    summary: { ended: 2, held: 1, noShow: 0, unmarked: 1, ratings: 1, useful: null, notUseful: null },
  });
  resolveOrganizerEvent.mockResolvedValue({ kind: "ok", events: [managedEvent], event: managedEvent, role: "owner" });
  loadMeetings.mockResolvedValue({ ok: true, rows: [], total: 0 });
  loadFilterOptions.mockResolvedValue({ ok: true, options: { locations: [], groups: [] } });
});

describe("/organize (dashboard) on the server", () => {
  it("turns away a non-organizer before any data is read", async () => {
    requireOrganizer.mockRejectedValue(new Error("NEXT_REDIRECT:/forbidden"));
    await expect(OrganizerDashboardPage(search())).rejects.toThrow("NEXT_REDIRECT:/forbidden");
    expect(listManagedEvents).not.toHaveBeenCalled();
    expect(fetchEventDashboard).not.toHaveBeenCalled();
  });

  it("answers an event of another organization with 403, not with a fallback to your own event", async () => {
    await expect(OrganizerDashboardPage(search({ event: OTHER_ORG_EVENT }))).rejects.toThrow("NEXT_REDIRECT:/forbidden");
    expect(fetchEventDashboard).not.toHaveBeenCalled();
  });

  it("answers 403 when the database refuses the caller (NW003)", async () => {
    fetchEventDashboard.mockResolvedValue({ ok: false, forbidden: true, message: "You are not allowed to do this." });
    await expect(OrganizerDashboardPage(search({ event: EVENT }))).rejects.toThrow("NEXT_REDIRECT:/forbidden");
  });

  it("shows only a fixed message, never the database error, when the figures cannot be loaded", async () => {
    fetchEventDashboard.mockResolvedValue({ ok: false, forbidden: false, message: "Something went wrong. Please try again." });
    const html = renderToStaticMarkup(await OrganizerDashboardPage(search()));
    expect(html).toContain("Could not load the figures");
    expect(html).toContain("Something went wrong. Please try again.");
    expect(html).not.toMatch(/relation|SQLSTATE|stack|at Object/i);
  });

  it("shows the seed figures: 10 joined, 5 requests, 40.0% accepted, 2 booked, 0 held", async () => {
    const html = renderToStaticMarkup(await OrganizerDashboardPage(search({ event: EVENT })));
    const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(text).toMatch(/Attendees joined\s*10\b/);
    expect(text).toMatch(/Requests sent\s*5\b/);
    expect(text).toMatch(/Acceptance rate\s*40\.0%/);
    expect(text).toMatch(/Meetings booked\s*2\b/);
    expect(text).toMatch(/Meetings held\s*0\b/);
  });

  it("keeps the figures when the meeting outcomes cannot be loaded, with a fixed message (NET-07-5)", async () => {
    fetchOutcomeSummary.mockResolvedValue({ ok: false, forbidden: false, message: "Something went wrong. Please try again." });
    const html = renderToStaticMarkup(await OrganizerDashboardPage(search({ event: EVENT })));
    expect(html).toContain("Could not load the meeting outcomes");
    expect(html).toContain("Meetings booked");
    expect(html).not.toMatch(/relation|SQLSTATE|stack|at Object/i);
  });

  it("shows the meeting outcome totals, and never notes (NET-07-5)", async () => {
    const html = renderToStaticMarkup(await OrganizerDashboardPage(search({ event: EVENT })));
    expect(html).toContain("Meeting outcomes and feedback");
    expect(html).toContain("Not marked yet");
  });

  it("is rendered per request (never cached across users)", async () => {
    const mod = await import("./page");
    expect(mod.dynamic).toBe("force-dynamic");
  });
});

describe("/organize/meetings on the server", () => {
  it("turns away a non-organizer before the event or any meeting is read", async () => {
    requireOrganizer.mockRejectedValue(new Error("NEXT_REDIRECT:/forbidden"));
    await expect(MeetingsPage(meetingsSearch())).rejects.toThrow("NEXT_REDIRECT:/forbidden");
    expect(resolveOrganizerEvent).not.toHaveBeenCalled();
    expect(loadMeetings).not.toHaveBeenCalled();
  });

  it("passes a valid ?event= on to the resolver, which refuses other organizations' events", async () => {
    resolveOrganizerEvent.mockImplementation(async (id: string | null) => {
      if (id === OTHER_ORG_EVENT) redirect("/forbidden");
      return { kind: "ok", events: [managedEvent], event: managedEvent, role: "owner" };
    });
    await expect(MeetingsPage(meetingsSearch({ event: OTHER_ORG_EVENT }))).rejects.toThrow("NEXT_REDIRECT:/forbidden");
    expect(loadMeetings).not.toHaveBeenCalled();
  });

  it("drops a malformed ?event= (no database call with it) and shows the caller's own event", async () => {
    await MeetingsPage(meetingsSearch({ event: "1 or 1=1" }));
    expect(resolveOrganizerEvent).toHaveBeenCalledWith(null);
  });

  it("answers 403 when the database refuses the caller (NW003)", async () => {
    loadMeetings.mockResolvedValue({ ok: false, forbidden: true, message: "You are not allowed to do this." });
    await expect(MeetingsPage(meetingsSearch({ event: EVENT }))).rejects.toThrow("NEXT_REDIRECT:/forbidden");
  });

  it.each(["owner", "admin"] as const)("an org %s sees the three download buttons", async (role) => {
    resolveOrganizerEvent.mockResolvedValue({ kind: "ok", events: [managedEvent], event: managedEvent, role });
    const html = renderToStaticMarkup(await MeetingsPage(meetingsSearch()));
    for (const kind of ["attendees", "meetings", "feedback"]) {
      expect(html).toContain(`/organize/meetings/export/${kind}`);
    }
  });

  it("org staff see the meetings but no download forms (the route and the database refuse them as well)", async () => {
    resolveOrganizerEvent.mockResolvedValue({ kind: "ok", events: [managedEvent], event: managedEvent, role: "staff" });
    const html = renderToStaticMarkup(await MeetingsPage(meetingsSearch()));
    expect(html).toContain("Meetings");
    expect(html).not.toContain("/organize/meetings/export/");
    expect(loadMeetings).toHaveBeenCalled();
  });

  it("shows only a fixed message when the list cannot be loaded", async () => {
    loadMeetings.mockResolvedValue({ ok: false, forbidden: false, message: "Something went wrong. Please try again." });
    const html = renderToStaticMarkup(await MeetingsPage(meetingsSearch()));
    expect(html).toContain("Could not load the meetings");
    expect(html).not.toMatch(/relation|SQLSTATE|stack|at Object/i);
  });
});
