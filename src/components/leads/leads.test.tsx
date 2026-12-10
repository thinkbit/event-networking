import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/(app)/leads/actions", () => ({ setNoteShared: vi.fn() }));

import type { Lead, SponsorSummary } from "@/lib/domain/leads";
import { LeadExportForm } from "./lead-export-form";
import { LeadsPagination } from "./leads-pagination";
import { LeadsTable } from "./leads-table";
import { ShareNoteForm } from "./share-note-form";
import { SponsorTable } from "./sponsor-table";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const SPONSOR = "c0000000-0000-4000-8000-000000000005";

const leads: Lead[] = [
  { id: "c0000000-0000-4000-8000-000000000003", name: "Sample Attendee 03", jobTitle: "Procurement Lead", company: "Sample Retail Corp", metVia: "scanned", sharedNote: "Interested; send pricing." },
  { id: "c0000000-0000-4000-8000-000000000004", name: "Sample Attendee 04", jobTitle: null, company: null, metVia: "both", sharedNote: null },
  { id: "c0000000-0000-4000-8000-000000000001", name: "Sample Attendee 01", jobTitle: "Buyer", company: "Sample Co.", metVia: "meeting", sharedNote: null },
];

const sponsor: SponsorSummary = {
  id: SPONSOR,
  name: "Sample Attendee 05",
  company: "Sample Cloud Sponsor",
  groupName: "Sponsor",
  leads: 1234,
  scanned: 1000,
  met: 300,
  sharedNotes: 5,
};

describe("LeadsTable", () => {
  it("is a named, keyboard-scrollable region with a caption and column headers", () => {
    const html = renderToStaticMarkup(<LeadsTable rows={leads} label="Leads of Sample Cloud Sponsor" />);
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-label="Leads of Sample Cloud Sponsor"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain("overflow-x-auto");
    expect(html).toContain("<caption");
    for (const header of ["Name", "Job title", "Company", "How met", "Shared note"]) expect(html).toContain(`>${header}</th>`);
  });

  it("shows the shared note and says plainly when there is none; never an email column", () => {
    const html = renderToStaticMarkup(<LeadsTable rows={leads} label="Leads" />);
    expect(html).toContain("Interested; send pricing.");
    expect(html.match(/No note shared/g)).toHaveLength(2);
    expect(html).not.toMatch(/mail|@example/i);
  });

  it("says how each lead was met in words, and a missing title or company is 'Not given'", () => {
    const html = renderToStaticMarkup(<LeadsTable rows={leads} label="Leads" />);
    expect(html).toContain("Scanned");
    expect(html).toContain("Scanned and met");
    expect(html).toContain("Met (meeting held)");
    expect(html.match(/Not given/g)).toHaveLength(2);
  });

  it("escapes what attendees typed (names and notes are user input)", () => {
    const html = renderToStaticMarkup(
      <LeadsTable rows={[{ ...leads[0], name: "<img src=x onerror=alert(1)>", sharedNote: "<script>alert(1)</script>" }]} label="Leads" />,
    );
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("adds the sponsor's own note column when asked", () => {
    const html = renderToStaticMarkup(
      <LeadsTable rows={leads.slice(0, 1)} label="My leads" noteColumn={{ header: "Your note", cell: () => <span>mine</span> }} />,
    );
    expect(html).toContain(">Your note</th>");
    expect(html).toContain("<span>mine</span>");
  });
});

describe("SponsorTable", () => {
  it("lists each sponsor with thousands separators and a labelled link to the report", () => {
    const html = renderToStaticMarkup(<SponsorTable eventId={EVENT} sponsors={[sponsor]} />);
    expect(html).toContain("1,234");
    expect(html).toContain("Sample Cloud Sponsor");
    expect(html).toContain("Sample Attendee 05 · Sponsor");
    expect(html).toContain(`href="/organize/leads/${SPONSOR}?event=${EVENT}"`);
    expect(html).toContain('Open report<span class="sr-only"> for Sample Cloud Sponsor</span>');
    expect(html).toContain('role="region"');
  });
});

describe("LeadsPagination", () => {
  const hrefFor = (p: number) => `/x?page=${p}`;
  it("says which leads are shown and links to the neighbours", () => {
    const html = renderToStaticMarkup(<LeadsPagination page={2} total={61} hrefFor={hrefFor} />);
    expect(html).toContain("Showing 26–50 of 61 leads");
    expect(html).toContain("Page 2 of 3");
    expect(html).toContain('href="/x?page=1"');
    expect(html).toContain('href="/x?page=3"');
  });
  it("has no links for a single page, and singular wording for one lead", () => {
    const html = renderToStaticMarkup(<LeadsPagination page={1} total={1} hrefFor={hrefFor} />);
    expect(html).toContain("Showing 1–1 of 1 lead");
    expect(html).not.toContain("<a ");
  });
});

describe("LeadExportForm", () => {
  it("is a POST form with the event and sponsor ids, a name that starts with the visible text, and a description", () => {
    const html = renderToStaticMarkup(
      <LeadExportForm action="/organize/leads/export" eventId={EVENT} sponsorId={SPONSOR} label="Download CSV of the leads of Sample Cloud Sponsor" describedBy="help" />,
    );
    expect(html).toContain('method="post"');
    expect(html).toContain('action="/organize/leads/export"');
    expect(html).toContain(`name="sponsor" value="${SPONSOR}"`);
    expect(html).toContain('aria-label="Download CSV of the leads of Sample Cloud Sponsor"');
    expect(html).toContain('aria-describedby="help"');
    expect(html).toContain("Download CSV");
  });
  it("a sponsor's own download sends no sponsor id at all", () => {
    const html = renderToStaticMarkup(<LeadExportForm action="/leads/export" eventId={EVENT} label="Download CSV of my leads" describedBy="h" />);
    expect(html).not.toContain('name="sponsor"');
    expect(html).toContain(`name="event" value="${EVENT}"`);
  });
});

describe("ShareNoteForm", () => {
  it("offers to share a private note and says it is private", () => {
    const html = renderToStaticMarkup(<ShareNoteForm contactId="30000000-0000-4000-8000-000000000001" note="Call back Monday." shared={false} who="Sample Attendee 03" />);
    expect(html).toContain("Call back Monday.");
    expect(html).toContain("Private: only you can read it");
    expect(html).toContain('name="shared" value="true"');
    expect(html).toContain("Share note");
    expect(html).toContain('<span class="sr-only"> about Sample Attendee 03</span>'); // name: "Share note about Sample Attendee 03"
    expect(html).not.toContain("aria-label");
  });
  it("offers to stop sharing a shared note", () => {
    const html = renderToStaticMarkup(<ShareNoteForm contactId="30000000-0000-4000-8000-000000000001" note="Call back Monday." shared who="Sample Attendee 03" />);
    expect(html).toContain("Shared with the organizers");
    expect(html).toContain('name="shared" value="false"');
    expect(html).toContain("Stop sharing");
    expect(html).toContain('<span class="sr-only"> note about Sample Attendee 03</span>');
  });
  it("has a status message that can take focus, so keyboard users are not dropped at the top", () => {
    const html = renderToStaticMarkup(<ShareNoteForm contactId="30000000-0000-4000-8000-000000000001" note="n" shared={false} who="x" />);
    expect(html).toContain('role="status"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain('aria-live="polite"');
  });
});
