import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * NET-08-5: the sponsor lead pages check the caller on the server. The proxy and the layout only look
 * at "has any org role"; these tests pin what the pages do themselves: non-organizers are turned away
 * before any data is read, an event of another organization is a 403 (never a silent fallback),
 * staff read the report but get no CSV button, and no page prints an email address.
 */
const requireOrganizer = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const notFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});
const resolveOrganizerEvent = vi.fn();
const loadSponsorSummaries = vi.fn();
const loadLeads = vi.fn();

vi.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url), notFound: () => notFound() }));
vi.mock("@/lib/auth/session", () => ({ requireOrganizer: () => requireOrganizer() }));
vi.mock("@/lib/meetings/event", () => ({ resolveOrganizerEvent: (id: string | null) => resolveOrganizerEvent(id) }));
vi.mock("@/lib/leads/queries", () => ({
  loadSponsorSummaries: (...args: unknown[]) => loadSponsorSummaries(...args),
  loadLeads: (...args: unknown[]) => loadLeads(...args),
}));

import SponsorLeadsPage from "./page";
import SponsorLeadReportPage from "./[sponsor]/page";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const SPONSOR = "c0000000-0000-4000-8000-000000000005";

const managedEvent = {
  id: EVENT,
  orgId: "a0000000-0000-4000-8000-000000000001",
  name: "Sample Business Expo 2026",
  startsOn: "2026-12-10",
  endsOn: "2026-12-11",
  status: "open" as const,
  timeZone: "Asia/Manila",
};
const summary = { id: SPONSOR, name: "Sample Attendee 05", company: "Sample Cloud Sponsor", groupName: "Sponsor", leads: 2, scanned: 2, met: 0, sharedNotes: 1 };
const rows = [
  { id: "c0000000-0000-4000-8000-000000000003", name: "Sample Attendee 03", jobTitle: "Procurement Lead", company: "Sample Retail Corp", metVia: "scanned" as const, sharedNote: "Interested in sample cloud credits." },
  { id: "c0000000-0000-4000-8000-000000000004", name: "Sample Attendee 04", jobTitle: null, company: null, metVia: "scanned" as const, sharedNote: null },
];

const listProps = (params: Record<string, string> = {}) =>
  ({ searchParams: Promise.resolve(params) }) as Parameters<typeof SponsorLeadsPage>[0];
const reportProps = (sponsor: string, params: Record<string, string> = {}) =>
  ({ params: Promise.resolve({ sponsor }), searchParams: Promise.resolve(params) }) as Parameters<typeof SponsorLeadReportPage>[0];

beforeEach(() => {
  vi.clearAllMocks();
  requireOrganizer.mockResolvedValue({ id: "user-1", isOrganizer: true });
  resolveOrganizerEvent.mockResolvedValue({ kind: "ok", events: [managedEvent], event: managedEvent, role: "owner" });
  loadSponsorSummaries.mockResolvedValue({ ok: true, sponsors: [summary] });
  loadLeads.mockResolvedValue({ ok: true, rows, total: 2 });
});

describe("/organize/leads (sponsor list)", () => {
  it("turns away a non-organizer before any data is read", async () => {
    requireOrganizer.mockRejectedValue(new Error("NEXT_REDIRECT:/forbidden"));
    await expect(SponsorLeadsPage(listProps())).rejects.toThrow("NEXT_REDIRECT:/forbidden");
    expect(resolveOrganizerEvent).not.toHaveBeenCalled();
    expect(loadSponsorSummaries).not.toHaveBeenCalled();
  });

  it("lists the sponsors with a link to each report, and never an email", async () => {
    const html = renderToStaticMarkup(await SponsorLeadsPage(listProps({ event: EVENT })));
    expect(html).toContain("Sample Cloud Sponsor");
    expect(html).toContain(`/organize/leads/${SPONSOR}?event=${EVENT}`);
    expect(html).toContain("only when the sponsor chose");
    expect(html).not.toMatch(/@|mail address(?!es are never)/i);
    expect(loadSponsorSummaries).toHaveBeenCalledWith(EVENT);
  });

  it("passes the requested event id on, and a malformed one is ignored", async () => {
    await SponsorLeadsPage(listProps({ event: EVENT.toUpperCase() }));
    expect(resolveOrganizerEvent).toHaveBeenLastCalledWith(EVENT);
    await SponsorLeadsPage(listProps({ event: "1 or 1=1" }));
    expect(resolveOrganizerEvent).toHaveBeenLastCalledWith(null);
  });

  it("answers 403 when the database refuses the caller (NW003)", async () => {
    loadSponsorSummaries.mockResolvedValue({ ok: false, forbidden: true, message: "You are not allowed to do this." });
    await expect(SponsorLeadsPage(listProps({ event: EVENT }))).rejects.toThrow("NEXT_REDIRECT:/forbidden");
  });

  it("shows what to do when there are no sponsors, and a retry when the list fails", async () => {
    loadSponsorSummaries.mockResolvedValue({ ok: true, sponsors: [] });
    expect(renderToStaticMarkup(await SponsorLeadsPage(listProps()))).toContain("No sponsors or exhibitors yet");
    loadSponsorSummaries.mockResolvedValue({ ok: false, forbidden: false, message: "Something went wrong. Please try again." });
    const html = renderToStaticMarkup(await SponsorLeadsPage(listProps()));
    expect(html).toContain("Could not load the sponsors");
    expect(html).toContain("Try again");
  });

  it("explains an organization with no events", async () => {
    resolveOrganizerEvent.mockResolvedValue({ kind: "none" });
    expect(renderToStaticMarkup(await SponsorLeadsPage(listProps()))).toContain("No events yet");
    expect(loadSponsorSummaries).not.toHaveBeenCalled();
  });
});

describe("/organize/leads/[sponsor] (one sponsor's report)", () => {
  it("turns away a non-organizer before any data is read", async () => {
    requireOrganizer.mockRejectedValue(new Error("NEXT_REDIRECT:/forbidden"));
    await expect(SponsorLeadReportPage(reportProps(SPONSOR))).rejects.toThrow("NEXT_REDIRECT:/forbidden");
    expect(loadLeads).not.toHaveBeenCalled();
  });

  it("is not found for an id that is not a uuid, before any lookup", async () => {
    await expect(SponsorLeadReportPage(reportProps("1 or 1=1"))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(resolveOrganizerEvent).not.toHaveBeenCalled();
    expect(loadLeads).not.toHaveBeenCalled();
  });

  it("shows the sponsor's leads, the shared note, and a CSV form for an owner", async () => {
    const html = renderToStaticMarkup(await SponsorLeadReportPage(reportProps(SPONSOR, { event: EVENT })));
    expect(html).toContain("Leads of Sample Cloud Sponsor");
    expect(html).toContain("Sample Attendee 03");
    expect(html).toContain("Interested in sample cloud credits.");
    expect(html).toContain("No note shared");
    expect(html).toContain('action="/organize/leads/export"');
    expect(html).toContain(`name="sponsor" value="${SPONSOR}"`);
    expect(html).not.toMatch(/@example|attendee03@/i);
    expect(loadLeads).toHaveBeenCalledWith(EVENT, SPONSOR, 1);
  });

  it("lets an admin download, and shows staff the report without the CSV button", async () => {
    resolveOrganizerEvent.mockResolvedValue({ kind: "ok", events: [managedEvent], event: managedEvent, role: "admin" });
    expect(renderToStaticMarkup(await SponsorLeadReportPage(reportProps(SPONSOR)))).toContain("/organize/leads/export");

    resolveOrganizerEvent.mockResolvedValue({ kind: "ok", events: [managedEvent], event: managedEvent, role: "staff" });
    const html = renderToStaticMarkup(await SponsorLeadReportPage(reportProps(SPONSOR)));
    expect(html).not.toContain("<form");
    expect(html).toContain("Only organization owners and admins can download the CSV");
    expect(html).toContain("Sample Attendee 03");
  });

  it("is not found for an attendee who is not a sponsor of this event (22023) or not in the sponsor list", async () => {
    loadLeads.mockResolvedValue({ ok: false, forbidden: false, notSponsor: true, message: "Something went wrong. Please try again." });
    await expect(SponsorLeadReportPage(reportProps(SPONSOR))).rejects.toThrow("NEXT_NOT_FOUND");
    loadLeads.mockResolvedValue({ ok: true, rows, total: 2 });
    loadSponsorSummaries.mockResolvedValue({ ok: true, sponsors: [] });
    await expect(SponsorLeadReportPage(reportProps(SPONSOR))).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("answers 403 when the database refuses the caller (NW003)", async () => {
    loadLeads.mockResolvedValue({ ok: false, forbidden: true, notSponsor: false, message: "You are not allowed to do this." });
    await expect(SponsorLeadReportPage(reportProps(SPONSOR))).rejects.toThrow("NEXT_REDIRECT:/forbidden");
  });

  it("says what a lead is when there are none, and handles a page past the end", async () => {
    loadLeads.mockResolvedValue({ ok: true, rows: [], total: 0 });
    expect(renderToStaticMarkup(await SponsorLeadReportPage(reportProps(SPONSOR)))).toContain("No leads yet");
    expect(renderToStaticMarkup(await SponsorLeadReportPage(reportProps(SPONSOR, { page: "9" })))).toContain("No leads on this page");
  });

  it("shows a retry when the leads cannot be loaded, with fixed text only", async () => {
    loadLeads.mockResolvedValue({ ok: false, forbidden: false, notSponsor: false, message: "Something went wrong. Please try again." });
    const html = renderToStaticMarkup(await SponsorLeadReportPage(reportProps(SPONSOR)));
    expect(html).toContain("Could not load the leads");
    expect(html).toContain("Something went wrong. Please try again.");
  });
});
