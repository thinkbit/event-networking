import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * NET-08-5: "My leads" is for sponsors and exhibitors only. The page asks the database for "my" leads
 * (no sponsor id), so what it shows is decided there; everyone else gets an explanation, not data.
 */
const getActiveAttendance = vi.fn();
const loadLeads = vi.fn();
const loadMyContactNotes = vi.fn();

vi.mock("@/app/(app)/leads/actions", () => ({ setNoteShared: vi.fn() }));
vi.mock("@/lib/attendee/attendance", () => ({ getActiveAttendance: () => getActiveAttendance() }));
vi.mock("@/lib/leads/queries", () => ({
  loadLeads: (...args: unknown[]) => loadLeads(...args),
  loadMyContactNotes: (...args: unknown[]) => loadMyContactNotes(...args),
}));

import MyLeadsPage from "./page";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const ME = "c0000000-0000-4000-8000-000000000005";
const LEAD = "c0000000-0000-4000-8000-000000000003";
const CONTACT = "30000000-0000-4000-8000-000000000001";

const active = { attendeeId: ME, event: { id: EVENT, name: "Sample Business Expo 2026", timeZone: "Asia/Manila" } };
const props = (params: Record<string, string> = {}) => ({ searchParams: Promise.resolve(params) }) as Parameters<typeof MyLeadsPage>[0];

beforeEach(() => {
  vi.clearAllMocks();
  getActiveAttendance.mockResolvedValue({ active, all: [active] });
  loadLeads.mockResolvedValue({
    ok: true,
    total: 1,
    rows: [{ id: LEAD, name: "Sample Attendee 03", jobTitle: "Procurement Lead", company: "Sample Retail Corp", metVia: "scanned", sharedNote: null }],
  });
  loadMyContactNotes.mockResolvedValue([{ id: CONTACT, leadId: LEAD, note: "Send the pricing sheet.", shared: false }]);
});

describe("/leads (My leads)", () => {
  it("asks to join an event first when the caller has not joined one, without reading any leads", async () => {
    getActiveAttendance.mockResolvedValue({ active: null, all: [] });
    expect(renderToStaticMarkup(await MyLeadsPage(props()))).toContain("Join an event first");
    expect(loadLeads).not.toHaveBeenCalled();
  });

  it("reads only the caller's own list: no sponsor id is passed", async () => {
    await MyLeadsPage(props());
    expect(loadLeads).toHaveBeenCalledWith(EVENT, null, 1);
    expect(loadMyContactNotes).toHaveBeenCalledWith(EVENT, ME, [LEAD]);
  });

  it("explains that the list is for sponsors when the database says the caller is not one", async () => {
    for (const refusal of [{ forbidden: true, notSponsor: false }, { forbidden: false, notSponsor: true }]) {
      loadLeads.mockResolvedValue({ ok: false, message: "x", ...refusal });
      const html = renderToStaticMarkup(await MyLeadsPage(props()));
      expect(html).toContain("Lead lists are for sponsors and exhibitors");
      expect(html).not.toContain("Sample Attendee 03");
      expect(html).not.toContain("Download CSV");
    }
    expect(loadMyContactNotes).not.toHaveBeenCalled();
  });

  it("shows the leads, the sponsor's own note with its share switch, and their own CSV button", async () => {
    const html = renderToStaticMarkup(await MyLeadsPage(props()));
    expect(html).toContain("Sample Attendee 03");
    expect(html).toContain("Send the pricing sheet.");
    expect(html).toContain("Private: only you can read it");
    expect(html).toContain('action="/leads/export"');
    expect(html).not.toContain('name="sponsor"');
    expect(html).not.toMatch(/@example|attendee03@/i);
  });

  it("offers no download and a hint when there are no leads yet", async () => {
    loadLeads.mockResolvedValue({ ok: true, rows: [], total: 0 });
    const html = renderToStaticMarkup(await MyLeadsPage(props()));
    expect(html).toContain("No leads yet");
    expect(html).not.toContain("Download CSV");
  });

  it("shows 'No note' for a lead without a contact note", async () => {
    loadMyContactNotes.mockResolvedValue([]);
    expect(renderToStaticMarkup(await MyLeadsPage(props()))).toContain("No note");
  });

  it("shows a retry with fixed text when the list cannot be loaded", async () => {
    loadLeads.mockResolvedValue({ ok: false, forbidden: false, notSponsor: false, message: "Something went wrong. Please try again." });
    const html = renderToStaticMarkup(await MyLeadsPage(props()));
    expect(html).toContain("Could not load your leads");
    expect(html).toContain("Something went wrong. Please try again.");
  });
});
