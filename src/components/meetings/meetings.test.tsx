import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { MeetingRow } from "@/lib/domain/meetings";
import { ExportPanel } from "./export-panel";
import { MeetingsFilters } from "./meetings-filters";
import { MeetingsTable } from "./meetings-table";
import { OutcomeButtons } from "./outcome-buttons";
import { MeetingsPagination } from "./meetings-pagination";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const LOC = "91000000-0000-4000-8000-000000000001";
const GROUP = "f0000000-0000-4000-8000-000000000001";

const meeting = (overrides: Partial<MeetingRow> = {}): MeetingRow => ({
  id: "10000000-0000-4000-8000-000000000001",
  day: "2026-12-10",
  startsAt: "2026-12-10T01:00:00+00:00",
  endsAt: "2026-12-10T01:15:00+00:00",
  locationId: LOC,
  locationName: "Table 1",
  status: "scheduled",
  a: { id: "c0000000-0000-4000-8000-000000000001", name: "Sample Attendee 01", company: "Sample Retail Corp", group: "Buyer" },
  b: { id: "c0000000-0000-4000-8000-000000000002", name: "Sample Attendee 02", company: null, group: "Seller" },
  bookedAt: "2026-12-09T08:00:00+00:00",
  ...overrides,
});

describe("MeetingsTable layout", () => {
  it("scrolls inside its own card, which is a labelled region you can reach with the keyboard", () => {
    const html = renderToStaticMarkup(<MeetingsTable rows={[meeting()]} timeZone="Asia/Manila" />);
    const wrapper = html.match(/^<div ([^>]*)>/)?.[1] ?? "";
    expect(wrapper).toContain('role="region"');
    expect(wrapper).toContain('aria-label="Meetings of this event, times in Asia/Manila"');
    expect(wrapper).toContain('tabindex="0"');
    const classes = wrapper.match(/class="([^"]*)"/)?.[1].split(" ") ?? [];
    // `relative` is the stage 3 fix: the sr-only row messages stay inside the scroll box.
    expect(classes).toEqual(expect.arrayContaining(["relative", "overflow-x-auto"]));
    expect(html).toContain('role="status"');
    expect(html).toContain("sr-only");
  });

  it("has a table name, column headers and a plain-word 'Outcome' column", () => {
    const html = renderToStaticMarkup(<MeetingsTable rows={[meeting()]} timeZone="Asia/Manila" />);
    expect(html).toContain("<caption");
    expect(html.match(/<th scope="col"/g)).toHaveLength(5);
    expect(html).toContain(">Outcome</th>");
    expect(html).not.toContain("Mark as</th>");
  });
});

describe("OutcomeButtons keyboard focus", () => {
  it("has a focusable confirmation, so focus has somewhere to go when the clicked button disappears", () => {
    const html = renderToStaticMarkup(<OutcomeButtons meetingId={meeting().id} status="scheduled" who="A and B" />);
    expect(html).toMatch(/<p[^>]*tabindex="-1"[^>]*role="status"|<p[^>]*role="status"[^>]*tabindex="-1"/);
    expect(html).toContain("Mark the meeting of A and B as held");
  });
});

describe("MeetingsTable", () => {
  it("shows time in the event time zone, location, both attendees and the status", () => {
    const html = renderToStaticMarkup(<MeetingsTable rows={[meeting()]} timeZone="Asia/Manila" />);
    expect(html).toContain("09:00–09:15");
    expect(html).toContain("Thu, Dec 10, 2026");
    expect(html).toContain("Table 1");
    expect(html).toContain("Sample Attendee 01");
    expect(html).toContain("Sample Retail Corp · Buyer");
    expect(html).toContain("Sample Attendee 02");
    expect(html).toContain("Scheduled");
    expect(html).toContain("times in Asia/Manila");
  });

  it("offers Held and No-show for a scheduled meeting", () => {
    const html = renderToStaticMarkup(<MeetingsTable rows={[meeting()]} timeZone="Asia/Manila" />);
    expect(html).toContain('value="held"');
    expect(html).toContain('value="no_show"');
    expect(html).toContain("Mark the meeting of Sample Attendee 01 and Sample Attendee 02 as held");
  });

  it("offers only the correction for a held meeting", () => {
    const html = renderToStaticMarkup(<MeetingsTable rows={[meeting({ status: "held" })]} timeZone="Asia/Manila" />);
    expect(html).toContain("Held");
    expect(html).toContain('value="no_show"');
    expect(html).not.toContain('value="held"');
  });

  it("offers no buttons for a cancelled meeting", () => {
    const html = renderToStaticMarkup(<MeetingsTable rows={[meeting({ status: "cancelled" })]} timeZone="Asia/Manila" />);
    expect(html).toContain("Cancelled");
    expect(html).not.toContain('name="status"');
  });
});

describe("MeetingsFilters", () => {
  const options = {
    locations: [{ id: LOC, name: "Table 1" }],
    groups: [{ id: GROUP, name: "Buyer" }],
  };
  const none = { day: null, status: null, location: null, group: null, page: 1 };

  it("is a GET form with the event, and labeled day, status, location and group selects", () => {
    const html = renderToStaticMarkup(
      <MeetingsFilters eventId={EVENT} days={["2026-12-10", "2026-12-11"]} options={options} filters={none} />,
    );
    expect(html).toContain('method="get"');
    expect(html).toContain(`name="event" value="${EVENT}"`);
    for (const label of ["Day", "Status", "Location", "Attendee group"]) expect(html).toContain(`>${label}</label>`);
    expect(html).toContain("Fri, Dec 11, 2026");
    expect(html).toContain("No-show");
    expect(html).toContain("Table 1");
    expect(html).toContain("Buyer");
    expect(html).not.toContain(">Clear filters<");
  });

  it("keeps the chosen filters selected and offers Clear filters", () => {
    const html = renderToStaticMarkup(
      <MeetingsFilters
        eventId={EVENT}
        days={["2026-12-10"]}
        options={options}
        filters={{ day: "2026-12-10", status: "held", location: LOC, group: GROUP, page: 1 }}
      />,
    );
    expect(html).toMatch(/<option value="2026-12-10" selected/);
    expect(html).toMatch(/<option value="held" selected/);
    expect(html).toMatch(new RegExp(`<option value="${LOC}" selected`));
    expect(html).toContain(">Clear filters<");
  });
});

describe("ExportPanel", () => {
  it("shows one POST form per export with the event and the time zone note (owners and admins)", () => {
    const html = renderToStaticMarkup(<ExportPanel eventId={EVENT} timeZone="Asia/Manila" canExport />);
    for (const kind of ["attendees", "meetings", "feedback"]) {
      expect(html).toContain(`action="/organize/meetings/export/${kind}"`);
      expect(html).toContain(`Download ${kind} CSV`);
    }
    expect(html.match(/method="post"/g)).toHaveLength(3);
    expect(html.match(new RegExp(`name="event" value="${EVENT}"`, "g"))).toHaveLength(3);
    expect(html).toContain("Asia/Manila");
    expect(html).toContain("audit log");
    expect(html).toContain("Messages and contact notes are never included");
  });

  it("gives each export its own heading and ties the button to its description", () => {
    const html = renderToStaticMarkup(<ExportPanel eventId={EVENT} timeZone="Asia/Manila" canExport />);
    expect(html.match(/<h3/g)).toHaveLength(3);
    // Not the same words as the page heading "Meetings", so a heading list is not ambiguous.
    expect(html).toContain("Meetings file</h3>");
    for (const kind of ["attendees", "meetings", "feedback"]) {
      expect(html).toContain(`id="export-${kind}-help"`);
      expect(html).toContain(`aria-describedby="export-${kind}-help"`);
    }
  });

  it("shows no download forms to staff", () => {
    const html = renderToStaticMarkup(<ExportPanel eventId={EVENT} timeZone="Asia/Manila" canExport={false} />);
    expect(html).not.toContain("<form");
    expect(html).toContain("only owners and admins");
  });
});

describe("MeetingsPagination", () => {
  const filters = { day: "2026-12-10", status: null, location: null, group: null, page: 2 } as const;

  it("says which meetings are shown and links to the neighbouring pages with the filters", () => {
    const html = renderToStaticMarkup(<MeetingsPagination eventId={EVENT} filters={filters} total={61} />);
    expect(html).toContain("Showing 26–50 of 61 meetings");
    expect(html).toContain("Page 2 of 3");
    expect(html).toContain(`href="/organize/meetings?event=${EVENT}&amp;day=2026-12-10"`);
    expect(html).toContain(`href="/organize/meetings?event=${EVENT}&amp;day=2026-12-10&amp;page=3"`);
  });

  it("writes the counts with thousands separators", () => {
    const html = renderToStaticMarkup(<MeetingsPagination eventId={EVENT} filters={{ ...filters, page: 41 }} total={2002} />);
    expect(html).toContain("Showing 1,001–1,025 of 2,002 meetings");
    expect(html).toContain("Page 41 of 81");
  });

  it("shows no page links for a single page", () => {
    const html = renderToStaticMarkup(<MeetingsPagination eventId={EVENT} filters={{ ...filters, page: 1 }} total={1} />);
    expect(html).toContain("Showing 1–1 of 1 meeting");
    expect(html).not.toContain("Next");
  });
});
