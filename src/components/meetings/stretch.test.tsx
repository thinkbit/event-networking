// NET-06-5: what the new screens and labels render. Static markup only (no browser here); the axe
// check of the two organizer screens is in e2e/meeting-requests-stretch.spec.ts.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/(app)/organize/meetings/limits/actions", () => ({ saveRequestLimits: vi.fn() }));
vi.mock("@/app/(app)/organize/meetings/book/actions", () => ({ bookMeeting: vi.fn() }));
vi.mock("@/app/(app)/organize/meetings/actions", () => ({ markMeetingOutcome: vi.fn() }));

import { AgendaList } from "@/components/agenda/agenda-list";
import { groupAgendaByDay, type AgendaMeeting } from "@/lib/domain/agenda";
import type { MeetingRow } from "@/lib/domain/meetings";
import { groupSlotsByDay } from "@/lib/domain/meeting-requests";
import { BookMeetingForm } from "./book-meeting-form";
import { MeetingsTable } from "./meetings-table";
import { RequestLimitsForm } from "./request-limits-form";

const EVENT = "e0000000-0000-4000-8000-000000000001";

const agendaMeeting = (overrides: Partial<AgendaMeeting> = {}): AgendaMeeting => ({
  id: "20000000-0000-4000-8000-000000000001",
  slotId: "10000000-0000-4000-8000-000000000001",
  startsAt: "2026-12-10T01:00:00Z",
  endsAt: "2026-12-10T01:15:00Z",
  locationName: "Table 1",
  status: "scheduled",
  otherId: "c0000000-0000-4000-8000-000000000002",
  otherName: "Sample Attendee 02",
  ...overrides,
});

const tableRow = (overrides: Partial<MeetingRow> = {}): MeetingRow => ({
  id: "10000000-0000-4000-8000-000000000001",
  day: "2026-12-10",
  startsAt: "2026-12-10T01:00:00+00:00",
  endsAt: "2026-12-10T01:15:00+00:00",
  locationId: "91000000-0000-4000-8000-000000000001",
  locationName: "Table 1",
  status: "scheduled",
  a: { id: "c0000000-0000-4000-8000-000000000001", name: "Sample Attendee 01", company: null, group: "Buyer" },
  b: { id: "c0000000-0000-4000-8000-000000000002", name: "Sample Attendee 02", company: null, group: "Seller" },
  bookedAt: "2026-12-09T08:00:00+00:00",
  ...overrides,
});

describe("“Booked by organizer” label", () => {
  it("shows on an organizer-booked meeting in the attendee's agenda, and only there", () => {
    const booked = renderToStaticMarkup(<AgendaList days={groupAgendaByDay([agendaMeeting({ bookedByOrganizer: true })], "Asia/Manila")} />);
    expect(booked).toContain("Booked by organizer");
    const requested = renderToStaticMarkup(<AgendaList days={groupAgendaByDay([agendaMeeting({ bookedByOrganizer: false })], "Asia/Manila")} />);
    expect(requested).not.toContain("Booked by organizer");
    const unknown = renderToStaticMarkup(<AgendaList days={groupAgendaByDay([agendaMeeting()], "Asia/Manila")} />);
    expect(unknown).not.toContain("Booked by organizer");
  });

  it("shows in the organizer's meetings table next to the status", () => {
    const html = renderToStaticMarkup(<MeetingsTable rows={[tableRow({ bookedByOrganizer: true }), tableRow({ id: "m2" })]} timeZone="Asia/Manila" />);
    expect(html.match(/Booked by organizer/g)).toHaveLength(1);
    expect(html).toContain("Scheduled");
  });
});

describe("RequestLimitsForm", () => {
  it("has a label for each box and fills in the saved limits", () => {
    const html = renderToStaticMarkup(<RequestLimitsForm eventId={EVENT} limits={{ maxRequestsPerDay: 5, maxPendingRequests: null }} canEdit />);
    expect(html).toContain('for="limit-per-day"');
    expect(html).toContain("Requests per attendee per day");
    expect(html).toContain('for="limit-pending"');
    expect(html).toContain("Pending requests at once");
    expect(html).toMatch(/id="limit-per-day"[^>]*value="5"|value="5"[^>]*id="limit-per-day"/);
    expect(html).toMatch(/id="limit-pending"[^>]*value=""|value=""[^>]*id="limit-pending"/);
    expect(html).toContain("Save limits");
    expect(html).toContain("Leave it blank for no limit");
  });

  it("is read-only for staff: disabled boxes, no save button, a note that says why", () => {
    const html = renderToStaticMarkup(<RequestLimitsForm eventId={EVENT} limits={{ maxRequestsPerDay: 5, maxPendingRequests: 3 }} canEdit={false} />);
    expect(html.match(/disabled=""/g)).toHaveLength(2);
    expect(html).not.toContain("Save limits");
    expect(html).toContain("Only owners and admins can change the request limits.");
  });
});

describe("BookMeetingForm", () => {
  const people = [
    { id: "c0000000-0000-4000-8000-000000000001", name: "Sample Attendee 01", company: "Sample Retail Corp", groupName: "Buyer" },
    { id: "c0000000-0000-4000-8000-000000000002", name: "Sample Attendee 02", company: null, groupName: null },
  ];
  const days = groupSlotsByDay(
    [{ id: "10000000-0000-4000-8000-000000000001", startsAt: "2026-12-10T01:00:00Z", endsAt: "2026-12-10T01:15:00Z" }],
    "Asia/Manila",
  );

  it("labels the two people and the slot, and groups slots by day", () => {
    const html = renderToStaticMarkup(<BookMeetingForm eventId={EVENT} people={people} peopleTruncated={false} days={days} />);
    expect(html).toContain('for="book-attendee-a"');
    expect(html).toContain("First attendee");
    expect(html).toContain('for="book-attendee-b"');
    expect(html).toContain("Second attendee");
    expect(html).toContain('for="book-slot"');
    expect(html).toContain('<optgroup label="Thu 10 Dec">');
    expect(html).toContain("9:00–9:15 AM");
    expect(html).toContain("Sample Attendee 01 (Sample Retail Corp, Buyer)");
    expect(html).toContain(">Sample Attendee 02<");
    expect(html).toContain("Book meeting");
  });

  it("says when the people list was cut short", () => {
    const html = renderToStaticMarkup(<BookMeetingForm eventId={EVENT} people={people} peopleTruncated days={days} />);
    expect(html).toContain("Only the first 2 attendees by name are listed.");
  });
});
