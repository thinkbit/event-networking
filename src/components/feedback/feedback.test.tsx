import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The server actions pull in cookies and Supabase; the markup does not need them.
vi.mock("@/app/(app)/agenda/feedback-actions", () => ({ saveMeetingFeedback: vi.fn(), setMeetingHappened: vi.fn() }));

import { OutcomeSummaryView } from "@/components/dashboard/outcome-summary";
import { groupAgendaByDay, type AgendaMeeting } from "@/lib/domain/agenda";
import { toOutcomeSummary, type OutcomeSummaryRow } from "@/lib/domain/meeting-feedback";
import { FeedbackForm } from "./feedback-form";
import { MeetingOutcomeControl } from "./meeting-outcome-control";
import { PastMeetings } from "./past-meetings";

const M1 = "92000000-0000-4000-8000-000000000001";
const M2 = "92000000-0000-4000-8000-000000000003";
const ATTACK = `<script>alert("x")</script><img src=x onerror=alert(1)> **bold**`;

describe("FeedbackForm (NET-07-5)", () => {
  const render = (initial: { useful: boolean | null; happened: boolean | null; note: string | null } | null = null, name = "Sample Attendee 02") =>
    renderToStaticMarkup(<FeedbackForm meetingId={M1} name={name} initial={initial} />);

  it("asks Useful or Not useful in a labelled group of two radio buttons, and has an optional, labelled note", () => {
    const html = render();
    expect(html).toContain("<fieldset");
    expect(html).toContain("<legend");
    expect(html).toContain("Was your meeting with Sample Attendee 02 useful?");
    expect(html.match(/type="radio"/g)).toHaveLength(2);
    expect(html).toContain(`name="useful-${M1}"`);
    expect(html).toContain(">Useful<");
    expect(html).toContain(">Not useful<");
    expect(html).toContain("Note about your meeting with Sample Attendee 02");
    expect(html).toContain("(optional)");
    expect(html).toMatch(/<label[^>]*for="feedback-note-/);
    expect(html).toContain(`id="feedback-note-${M1}"`);
  });

  it("says who can see the feedback, and has one submit button with an always-present live region", () => {
    const html = render();
    expect(html).toContain("Only you can see your feedback. Organizers see totals only.");
    expect(html).toContain("0 / 1,000 characters");
    expect(html.match(/type="submit"/g)).toHaveLength(1);
    expect(html).toContain("Save feedback");
    expect(html).toContain('aria-live="polite"');
  });

  it("starts empty with nothing chosen, and restores the caller's earlier rating and note", () => {
    expect(render()).not.toMatch(/\schecked(=|\s|>)/); // the attribute, not the has-[:checked] class
    const useful = render({ useful: true, happened: true, note: "Good intro." });
    expect(useful).toMatch(/value="yes"[^>]*checked|checked[^>]*value="yes"/);
    expect(useful).toContain("Good intro.");
    expect(useful).toContain("11 / 1,000 characters");
    const notUseful = render({ useful: false, happened: null, note: null });
    expect(notUseful).toMatch(/value="no"[^>]*checked|checked[^>]*value="no"/);
    expect(notUseful).not.toMatch(/value="yes"[^>]*checked|checked[^>]*value="yes"/);
  });

  it("gives each meeting's radios their own name, so two forms on a page do not share a choice", () => {
    const other = renderToStaticMarkup(<FeedbackForm meetingId={M2} name="Sample Attendee 05" initial={null} />);
    expect(other).toContain(`name="useful-${M2}"`);
    expect(other).not.toContain(`name="useful-${M1}"`);
  });

  it("shows the name and a saved note as plain text: markup is escaped", () => {
    const html = render({ useful: true, happened: null, note: ATTACK }, ATTACK);
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("**bold**");
  });
});

describe("MeetingOutcomeControl", () => {
  const render = (status: "scheduled" | "held" | "no_show", answer: boolean | null) =>
    renderToStaticMarkup(<MeetingOutcomeControl meetingId={M1} name="Sample Attendee 02" status={status} answer={answer} />);

  it("is a labelled group with a Yes and a No button", () => {
    const html = render("scheduled", null);
    expect(html).toContain('role="group"');
    expect(html).toMatch(/aria-labelledby="[^"]+"/);
    expect(html).toContain("Did this meeting with Sample Attendee 02 happen?");
    expect(html).toContain("Yes, it happened");
    expect(html).toContain("No, it did not happen");
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html.match(/type="button"/g)).toHaveLength(2);
  });

  it("shows the meeting's status and which answer the caller gave (aria-pressed)", () => {
    expect(render("scheduled", null)).toContain("Not marked yet");
    expect(render("scheduled", null).match(/aria-pressed="false"/g)).toHaveLength(2);
    const yes = render("held", true);
    expect(yes).toContain(">Held<");
    expect(yes.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(yes.indexOf('aria-pressed="true"')).toBeLessThan(yes.indexOf("No, it did not happen"));
    const no = render("no_show", false);
    expect(no).toContain("Did not happen");
    expect(no.indexOf('aria-pressed="true"')).toBeGreaterThan(no.indexOf("Yes, it happened"));
  });

  it("keeps a live region on the page so a result is announced", () => {
    expect(render("held", true)).toContain('aria-live="polite"');
  });
});

describe("PastMeetings", () => {
  const meeting = (id: string, status: AgendaMeeting["status"], startsAt: string, endsAt: string, name: string): AgendaMeeting => ({
    id,
    slotId: `slot-${id}`,
    startsAt,
    endsAt,
    locationName: "Table 4",
    status,
    otherId: "c0000000-0000-4000-8000-000000000002",
    otherName: name,
  });
  const days = groupAgendaByDay(
    [
      meeting(M1, "scheduled", "2026-12-10T01:00:00Z", "2026-12-10T01:15:00Z", "Sample Attendee 02"),
      meeting(M2, "held", "2026-12-12T01:00:00Z", "2026-12-12T01:15:00Z", "Sample Attendee 05"),
    ],
    "Asia/Manila",
  );

  it("shows the outcome control and the feedback form for a meeting that is over, grouped by day", () => {
    const html = renderToStaticMarkup(<PastMeetings days={days} feedback={{}} open={new Set([M1, M2])} />);
    expect(html.match(/<h3/g)).toHaveLength(2);
    expect(html.match(/<fieldset/g)).toHaveLength(2);
    expect(html.match(/role="group"/g)).toHaveLength(2);
    expect(html).toContain("Table 4");
    expect(html).toContain('href="/directory/c0000000-0000-4000-8000-000000000002"');
  });

  it("keeps both closed for a meeting marked early that has not ended", () => {
    const html = renderToStaticMarkup(<PastMeetings days={days} feedback={{}} open={new Set([M1])} />);
    expect(html.match(/<fieldset/g)).toHaveLength(1);
    expect(html).toContain("once it is over, after 9:15 AM");
  });

  it("passes only the caller's own feedback to the form, and never an email", () => {
    const html = renderToStaticMarkup(
      <PastMeetings days={days} feedback={{ [M1]: { useful: true, happened: true, note: "My private note." } }} open={new Set([M1, M2])} />,
    );
    expect(html).toContain("My private note.");
    expect(html).not.toContain("@example");
  });
});

describe("OutcomeSummaryView (organizers)", () => {
  const row: OutcomeSummaryRow = { meetings_ended: 12, meetings_held: 8, meetings_no_show: 2, meetings_unmarked: 2, ratings: 10, ratings_useful: 7, ratings_not_useful: 3 };
  const render = (r: OutcomeSummaryRow = row) => renderToStaticMarkup(<OutcomeSummaryView summary={toOutcomeSummary(r)} />);

  it("shows ended, held, no-show and not-marked counts as a description list", () => {
    const html = render();
    expect(html).toContain("<dl");
    expect(html).toContain("Meetings ended");
    expect(html).toContain("Held");
    expect(html).toContain("No-show");
    expect(html).toContain("Not marked yet");
    expect(html).toMatch(/Held<\/dt><dd[^>]*>8</);
    expect(html).toMatch(/No-show<\/dt><dd[^>]*>2</);
  });

  it("shows the useful share from 3 ratings and says who can see what", () => {
    const html = render();
    expect(html).toContain("70.0%");
    expect(html).toContain("7 of 10 ratings");
    expect(html).toContain("never who rated, or what they wrote");
  });

  it("withholds the split below 3 ratings and explains why", () => {
    const html = render({ ...row, ratings: 2, ratings_useful: null, ratings_not_useful: null });
    expect(html).not.toContain("70.0%");
    expect(html).toContain("2 ratings so far. The split shows from 3 ratings");
    expect(render({ ...row, ratings: 0, ratings_useful: null, ratings_not_useful: null })).toContain("No ratings yet");
  });
});
