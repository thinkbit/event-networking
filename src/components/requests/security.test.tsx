import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import AgendaError from "@/app/(app)/agenda/error";
import RequestsError from "@/app/(app)/requests/error";
import { AgendaList } from "@/components/agenda/agenda-list";
import { groupAgendaByDay, type AgendaMeeting } from "@/lib/domain/agenda";
import { groupSlotsByDay, type RequestView } from "@/lib/domain/meeting-requests";
import { RequestForm } from "./request-form";
import { RequestList } from "./request-list";

/**
 * NET-06-3: text written by other people (the request message, names, table names) is shown as plain
 * text. React escapes text children; these tests fail if anyone switches to dangerouslySetInnerHTML,
 * builds an HTML string, or turns user text into a link or an attribute without escaping.
 */
const PAYLOADS = [
  "<script>alert(1)</script>",
  '<img src=x onerror="alert(1)">',
  '"><svg onload=alert(1)>',
  "<a href=\"javascript:alert(1)\">click</a>",
  "javascript:alert(1)",
  "</p><iframe src=//evil.example></iframe>",
  "<style>body{display:none}</style>",
  "&lt;already&gt; &amp; entities",
  "{{constructor.constructor('alert(1)')()}}",
  "${alert(1)}",
];

const request = (overrides: Partial<RequestView> = {}): RequestView => ({
  id: "92000000-0000-4000-8000-000000000001",
  fromAttendeeId: "c0000000-0000-4000-8000-000000000001",
  toAttendeeId: "c0000000-0000-4000-8000-000000000002",
  slotId: "10000000-0000-4000-8000-000000000001",
  message: "Sample hello",
  status: "pending",
  createdAt: "2026-12-09T00:00:00Z",
  otherId: "c0000000-0000-4000-8000-000000000001",
  otherName: "Sample Attendee 01",
  direction: "received",
  startsAt: "2026-12-10T01:00:00Z",
  endsAt: "2026-12-10T01:15:00Z",
  locationName: null,
  reschedulesMeetingId: null,
  meetingStatus: null,
  meetingMoved: false,
  currentStartsAt: null,
  currentEndsAt: null,
  ...overrides,
});

const meeting = (overrides: Partial<AgendaMeeting> = {}): AgendaMeeting => ({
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

/**
 * The markup with every text and every attribute value blanked: what is left is the tags and the
 * attribute names. If user text could add an element or an attribute, it would differ from the
 * markup rendered for harmless text. (React's own form-replay <script> and the icon <svg>s are in both.)
 */
function structure(html: string): string {
  return html.replace(/="[^"]*"/g, '=""').replace(/>[^<]+</g, "><");
}

function expectInert(render: (text: string) => React.ReactElement, text: string) {
  const html = renderToStaticMarkup(render(text));
  expect(structure(html)).toBe(structure(renderToStaticMarkup(render("Sample harmless text"))));
  expect(html).not.toMatch(/href="javascript:/i);
  expect(html).not.toMatch(/\son[a-z]+="/i); // an inline event handler attribute
}

describe("a request message is shown as plain text", () => {
  it.each(PAYLOADS)("%s", (message) => {
    for (const direction of ["received", "sent"] as const) {
      expectInert((text) => <RequestList label="x" requests={[request({ message: text, direction })]} timeZone="Asia/Manila" />, message);
    }
  });

  it("keeps the visible text, escaped, and does not make a link out of it", () => {
    const html = renderToStaticMarkup(<RequestList label="x" requests={[request({ message: '<a href="javascript:alert(1)">click</a>' })]} timeZone="Asia/Manila" />);
    expect(html).toContain("&lt;a href=&quot;javascript:alert(1)&quot;&gt;click&lt;/a&gt;");
    expect(html.match(/<a /g)?.length).toBe(1); // only the link to the sender's profile
  });

  it("shows a URL in a message as text, not as a link", () => {
    const html = renderToStaticMarkup(<RequestList label="x" requests={[request({ message: "see https://evil.example/login" })]} timeZone="Asia/Manila" />);
    expect(html).toContain("see https://evil.example/login");
    expect(html).not.toContain('href="https://evil.example');
  });

  it("keeps line breaks without interpreting them as markup", () => {
    const html = renderToStaticMarkup(<RequestList label="x" requests={[request({ message: "line one\nline two" })]} timeZone="Asia/Manila" />);
    expect(html).toContain("whitespace-pre-wrap");
    expect(html).not.toContain("<br");
  });
});

describe("names of people and tables are shown as plain text", () => {
  it.each(PAYLOADS)("%s in a name, in the list, the labels and the agenda", (name) => {
    expectInert(
      (text) => (
        <RequestList label="x" requests={[request({ otherName: text }), request({ id: "r2", direction: "sent", otherName: text })]} timeZone="Asia/Manila" />
      ),
      name,
    );
    expectInert((text) => <AgendaList days={groupAgendaByDay([meeting({ otherName: text, locationName: text })], "Asia/Manila")} />, name);
  });

  it("escapes quotes in accessible names so an attribute cannot be broken out of", () => {
    const html = renderToStaticMarkup(<RequestList label="x" requests={[request({ otherName: 'Sample" onfocus="alert(1)' })]} timeZone="Asia/Manila" />);
    expect(html).toContain('aria-label="Accept the request from Sample&quot; onfocus=&quot;alert(1)"');
    expect(html).not.toContain('onfocus="alert(1)"');
  });

  it("builds the profile link from the id only, never from the name", () => {
    const html = renderToStaticMarkup(<RequestList label="x" requests={[request({ otherName: "../../admin" })]} timeZone="Asia/Manila" />);
    expect(html).toContain('href="/directory/c0000000-0000-4000-8000-000000000001"');
    expect(html).not.toContain('href="/directory/../../admin"');
  });
});

describe("the request form", () => {
  const days = groupSlotsByDay([{ id: "10000000-0000-4000-8000-000000000001", startsAt: "2026-12-10T01:00:00Z", endsAt: "2026-12-10T01:15:00Z" }], "Asia/Manila");

  it.each(PAYLOADS)("shows the recipient name %s as text", (name) => {
    expectInert((text) => <RequestForm toAttendeeId="c0000000-0000-4000-8000-000000000004" toName={text} days={days} />, name);
  });

  it("posts only the recipient, the slot and the message (no sender, no table)", () => {
    const html = renderToStaticMarkup(<RequestForm toAttendeeId="c0000000-0000-4000-8000-000000000004" toName="Sample Attendee 04" days={days} />);
    const names = [...html.matchAll(/<(?:input|textarea|select)[^>]*\sname="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(names)).toEqual(new Set(["toAttendeeId", "slotId", "message"]));
    expect(html).not.toMatch(/name="(fromAttendeeId|locationId|status|eventId)"/);
  });
});

describe("error screens never show what went wrong", () => {
  const error = new Error('relation "networking.meeting_requests" does not exist at /app/.next/server/chunks/42.js:1:1');
  Object.assign(error, { digest: "1234567890", cause: { code: "XX000", detail: "secret detail" } });

  it.each([
    ["/requests", RequestsError],
    ["/agenda", AgendaError],
  ])("%s shows a plain message with Try again", (_route, Screen) => {
    const html = renderToStaticMarkup(<Screen error={error} retry={() => undefined} />);
    expect(html).toContain("Try again");
    for (const leak of ["relation", "networking.", "meeting_requests", ".next", "chunks", "1234567890", "XX000", "secret detail", "Error:"]) {
      expect(html).not.toContain(leak);
    }
  });
});
