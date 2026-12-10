import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { groupSlotsByDay, type RequestView } from "@/lib/domain/meeting-requests";
import { RequestForm } from "./request-form";
import { RequestList } from "./request-list";

const request = (overrides: Partial<RequestView> = {}): RequestView => ({
  id: "92000000-0000-4000-8000-000000000001",
  fromAttendeeId: "c0000000-0000-4000-8000-000000000001",
  toAttendeeId: "c0000000-0000-4000-8000-000000000002",
  slotId: "10000000-0000-4000-8000-000000000001",
  message: "Sample hello <b>not bold</b>",
  status: "pending",
  createdAt: "2026-12-09T00:00:00Z",
  otherId: "c0000000-0000-4000-8000-000000000001",
  otherName: "Sample Attendee 01",
  direction: "received",
  startsAt: "2026-12-10T01:00:00Z",
  endsAt: "2026-12-10T01:15:00Z",
  locationName: null,
  ...overrides,
});

describe("RequestList", () => {
  it("shows a pending request you received with Accept and Decline, named for the sender", () => {
    const html = renderToStaticMarkup(<RequestList label="Requests you received" requests={[request()]} timeZone="Asia/Manila" />);
    expect(html).toContain("Sample Attendee 01");
    expect(html).toContain("Thu 10 Dec, 09:00–09:15");
    expect(html).toContain("Pending");
    expect(html).toContain('aria-label="Accept the request from Sample Attendee 01"');
    expect(html).toContain('aria-label="Decline the request from Sample Attendee 01"');
    expect(html).toContain('aria-label="Requests you received"');
  });

  it("shows markup in a message as plain text", () => {
    const html = renderToStaticMarkup(<RequestList label="x" requests={[request()]} timeZone="Asia/Manila" />);
    expect(html).toContain("&lt;b&gt;not bold&lt;/b&gt;");
    expect(html).not.toContain("<b>not bold</b>");
  });

  it("shows a pending request you sent without any buttons", () => {
    const html = renderToStaticMarkup(<RequestList label="x" requests={[request({ direction: "sent" })]} timeZone="Asia/Manila" />);
    expect(html).toContain("Pending");
    expect(html).not.toContain("Accept");
    expect(html).not.toContain("Decline");
  });

  it("shows the assigned table on an accepted request", () => {
    const html = renderToStaticMarkup(
      <RequestList label="x" requests={[request({ status: "accepted", locationName: "Table 1" })]} timeZone="Asia/Manila" />,
    );
    expect(html).toContain("Accepted");
    expect(html).toContain("Meeting at Table 1");
    expect(html).not.toContain("Accept the request");
  });

  it("shows a declined request as declined, without buttons", () => {
    const html = renderToStaticMarkup(<RequestList label="x" requests={[request({ status: "declined" })]} timeZone="Asia/Manila" />);
    expect(html).toContain("Declined");
    expect(html).not.toContain("Accept the request");
  });
});

describe("RequestForm", () => {
  const days = groupSlotsByDay(
    [
      { id: "10000000-0000-4000-8000-000000000001", startsAt: "2026-12-10T01:00:00Z", endsAt: "2026-12-10T01:15:00Z" },
      { id: "10000000-0000-4000-8000-000000000002", startsAt: "2026-12-11T05:00:00Z", endsAt: "2026-12-11T05:15:00Z" },
    ],
    "Asia/Manila",
  );

  it("offers each free slot as a labelled radio button, grouped by day", () => {
    const html = renderToStaticMarkup(<RequestForm toAttendeeId="c0000000-0000-4000-8000-000000000004" toName="Sample Attendee 04" days={days} />);
    expect(html).toContain("Thu 10 Dec");
    expect(html).toContain("Fri 11 Dec");
    expect(html).toContain("09:00–09:15");
    expect(html).toContain("13:00–13:15");
    expect(html.match(/type="radio"/g)).toHaveLength(2);
    expect(html).toContain('name="slotId"');
  });

  it("has a labelled message box with a 300-character counter and posts only the recipient", () => {
    const html = renderToStaticMarkup(<RequestForm toAttendeeId="c0000000-0000-4000-8000-000000000004" toName="Sample Attendee 04" days={days} />);
    expect(html).toContain('for="request-message"');
    expect(html).toContain("300 of 300 characters left");
    expect(html).toContain('name="toAttendeeId"');
    expect(html).not.toContain('name="fromAttendeeId"');
    expect(html).toContain("Send request to Sample Attendee 04");
  });
});
