import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AgendaList } from "@/components/agenda/agenda-list";
import { groupAgendaByDay, type AgendaMeeting } from "@/lib/domain/agenda";
import { groupSlotsByDay } from "@/lib/domain/meeting-requests";
import { AnswerButtons } from "./answer-buttons";
import { CancelRequestButton } from "./cancel-request-button";
import { RequestForm } from "./request-form";
import { RescheduleForm } from "./reschedule-form";
import { SlotPicker } from "./slot-picker";
import { StatusFilter } from "./status-filter";

/**
 * NET-06-4 (polish): the markup contracts behind the UX and accessibility pass. What needs a real
 * browser (axe, sizes at 375 px, double clicks) is in e2e/meeting-requests-polish.spec.ts.
 */

// Thu 10 Dec 2026, 9:15 AM and 9:30 AM in Asia/Manila; a second day at 1:00 PM.
const days = groupSlotsByDay(
  [
    { id: "10000000-0000-4000-8000-000000000001", startsAt: "2026-12-10T01:15:00Z", endsAt: "2026-12-10T01:30:00Z" },
    { id: "10000000-0000-4000-8000-000000000002", startsAt: "2026-12-10T01:30:00Z", endsAt: "2026-12-10T01:45:00Z" },
    { id: "10000000-0000-4000-8000-000000000003", startsAt: "2026-12-11T05:00:00Z", endsAt: "2026-12-11T05:20:00Z" },
  ],
  "Asia/Manila",
);

const noop = () => undefined;

describe("SlotPicker", () => {
  const html = renderToStaticMarkup(<SlotPicker days={days} value="" onChange={noop} legend="Pick a time" />);

  it("scrolls inside its own box with a capped height on a page", () => {
    expect(html).toMatch(/data-slot="slot-picker-scroll" class="overflow-y-auto [^"]*\bmax-h-\[min\(40dvh,20rem\)\]"/);
  });

  it("keeps each day's name on top while its times scroll, and labels each day's group by it", () => {
    expect(html).toContain('role="group" aria-labelledby="slot-day-2026-12-10"');
    expect(html).toMatch(/<h3 id="slot-day-2026-12-10" class="[^"]*\bsticky top-0\b[^"]*">Thu 10 Dec<\/h3>/);
  });

  it("offers each time as a radio button with a 44 px target on a phone and a 12-hour label", () => {
    expect(html.match(/type="radio"/g)).toHaveLength(3);
    expect(html.match(/\bmin-h-11\b/g)).toHaveLength(3);
    expect(html).toContain("9:15–9:30 AM");
    expect(html).toContain("1:00–1:20 PM");
  });

  it("puts the input inside a positioned label (sr-only cannot escape the scroll box) with a visible focus ring", () => {
    expect(html).toMatch(/<label class="group relative [^"]*has-\[:focus-visible\]:ring-\[3px\]/);
    expect(html).toContain('class="sr-only"');
  });

  it("is one labelled, required radio group", () => {
    expect(html).toMatch(/^<div role="radiogroup" aria-labelledby="slot-picker-label" aria-describedby="slot-picker-hint" aria-required="true"/);
    expect(html).toContain('<p id="slot-picker-label" class="shrink-0 text-sm font-medium">Pick a time</p>');
  });

  it("marks the chosen time with a tick as well as a colour, and says how many times are free", () => {
    expect(html).toContain("group-has-[:checked]:block");
    expect(html).toContain("3 free times, shown in the event&#x27;s time zone.");
    expect(html).toContain('aria-describedby="slot-picker-hint"');
  });
});

describe("RequestForm (inside the request dialog)", () => {
  const html = renderToStaticMarkup(
    <RequestForm
      toAttendeeId="c0000000-0000-4000-8000-000000000004"
      toName="Sample Attendee 04"
      days={days}
      cancel={<button type="button">Cancel</button>}
    />,
  );

  it("gives the times the height between a fixed header and a fixed footer, scrolling inside", () => {
    expect(html).toMatch(/^<form class="flex min-h-0 flex-1 flex-col"/);
    expect(html).toContain('class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-4"');
    expect(html).toMatch(/<div role="radiogroup" [^>]*class="min-w-0 flex min-h-0 flex-1 flex-col"/);
    expect(html).toMatch(/data-slot="slot-picker-scroll" class="overflow-y-auto [^"]*\bmin-h-28 flex-1"/);
    expect(html).toContain('class="shrink-0 space-y-3 border-t px-6 py-4"');
  });

  it("keeps Send disabled until a time is picked, and says so", () => {
    expect(html).toMatch(/<button[^>]*type="submit" disabled=""[^>]*aria-label="Send request to Sample Attendee 04"/);
    expect(html).toContain("Pick a time to send the request.");
  });

  it("puts Cancel before Send, side by side even on a phone, both 44 px tall there", () => {
    expect(html.indexOf(">Cancel</button>")).toBeLessThan(html.indexOf(">Send request</button>"));
    expect(html).toContain('class="grid grid-cols-2 gap-2 sm:flex sm:justify-end"');
    expect(html).toMatch(/aria-label="Send request to Sample Attendee 04"/);
    expect(html).toMatch(/class="[^"]*\bh-11 sm:h-9\b[^"]*"[^>]*type="submit"/);
  });

  it("labels the message as optional with the counter as its description", () => {
    expect(html).toMatch(/<label[^>]*for="request-message">Message <span[^>]*>\(optional\)<\/span><\/label>/);
    expect(html).toContain('aria-describedby="request-message-hint"');
  });
});

describe("RescheduleForm", () => {
  const html = renderToStaticMarkup(
    <RescheduleForm meetingId="20000000-0000-4000-8000-000000000001" otherName="Sample Attendee 02" days={days} />,
  );

  it("uses the same picker and message, with Propose first and Cancel back to the agenda", () => {
    expect(html).toContain('data-slot="slot-picker-scroll"');
    expect(html).toContain('for="request-message"');
    expect(html.indexOf(">Propose this time</button>")).toBeLessThan(html.indexOf('href="/agenda"'));
    expect(html).toContain('aria-label="Propose this time to Sample Attendee 02"');
    expect(html).toContain("Pick a time to propose it.");
  });
});

describe("AnswerButtons and CancelRequestButton", () => {
  it("are 44 px tall on a phone, name the person, and share one live message for errors", () => {
    const html = renderToStaticMarkup(<AnswerButtons requestId="92000000-0000-4000-8000-000000000001" name="Sample Attendee 01" />);
    expect(html.match(/\bh-11 sm:h-8\b/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Accept the request from Sample Attendee 01"');
    expect(html).toContain('aria-label="Decline the request from Sample Attendee 01"');
    expect(html).not.toContain('disabled=""');
    expect(html.match(/aria-live="polite"/g)).toHaveLength(1);
  });

  it("puts Accept and Decline side by side on a phone", () => {
    const html = renderToStaticMarkup(<AnswerButtons requestId="92000000-0000-4000-8000-000000000001" name="Sample Attendee 01" />);
    expect(html).toContain('class="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap"');
  });

  it("gives Cancel request the same size", () => {
    const html = renderToStaticMarkup(<CancelRequestButton requestId="92000000-0000-4000-8000-000000000001" name="Sample Attendee 01" />);
    expect(html).toMatch(/\bh-11 sm:h-8\b/);
    expect(html).toContain('aria-label="Cancel request to Sample Attendee 01"');
  });
});

describe("StatusFilter", () => {
  it("is the app's shared FilterNav (button-styled links, counts in brackets)", () => {
    const html = renderToStaticMarkup(<StatusFilter active="pending" requests={[{ status: "pending" }, { status: "declined" }]} />);
    expect(html).toContain('<nav aria-label="Filter requests by status"');
    expect(html.match(/data-slot="button"/g)).toHaveLength(6);
    expect(html).toContain("(1)");
  });
});

describe("AgendaList at a glance", () => {
  const meeting = (overrides: Partial<AgendaMeeting> = {}): AgendaMeeting => ({
    id: "20000000-0000-4000-8000-000000000001",
    slotId: "10000000-0000-4000-8000-000000000001",
    startsAt: "2026-12-10T01:15:00Z",
    endsAt: "2026-12-10T01:30:00Z",
    locationName: "Table 4",
    status: "scheduled",
    otherId: "c0000000-0000-4000-8000-000000000002",
    otherName: "Sample Attendee 02",
    ...overrides,
  });

  it('leads each meeting with "9:15 AM · Table 4" in large type', () => {
    const html = renderToStaticMarkup(<AgendaList days={groupAgendaByDay([meeting()], "Asia/Manila")} />);
    expect(html).toMatch(/<p data-slot="agenda-headline" class="text-2xl [^"]*sm:text-3xl">9:15 AM · Table 4<\/p>/);
  });

  it("follows with the full time range as a machine-readable time, and the length", () => {
    const html = renderToStaticMarkup(<AgendaList days={groupAgendaByDay([meeting()], "Asia/Manila")} />);
    expect(html).toContain('<time dateTime="2026-12-10T01:15:00Z">9:15–9:30 AM</time> · 15 min');
  });

  it("underlines the person's name (a link is not told apart by colour alone) and makes the buttons 44 px on a phone", () => {
    const html = renderToStaticMarkup(<AgendaList days={groupAgendaByDay([meeting()], "Asia/Manila")} />);
    expect(html).toMatch(/With <a class="[^"]*\bunderline\b[^"]*" href="\/directory\/c0000000-0000-4000-8000-000000000002">Sample Attendee 02<\/a>/);
    expect(html.match(/\bh-11 sm:h-8\b/g)).toHaveLength(2);
  });
});
