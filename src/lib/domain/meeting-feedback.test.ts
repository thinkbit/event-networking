import { describe, expect, it } from "vitest";

import { NETWORKING_ERRORS } from "./errors";
import {
  answeredOutcome,
  canGiveFeedback,
  FEEDBACK_NOTE_MAX_LENGTH,
  feedbackErrorMessage,
  happenedInput,
  hasEnded,
  MIN_RATINGS_FOR_SPLIT,
  nextStatus,
  outcomeLabel,
  parseOutcomeSummary,
  saveFeedbackInput,
  splitUpcomingPast,
  toOutcomeSummary,
  usefulPercent,
} from "./meeting-feedback";

const MEETING = "92000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-10T03:00:00Z");

describe("hasEnded / canGiveFeedback (NET-07-5)", () => {
  it("a meeting is over from the moment its slot ends, not before", () => {
    expect(hasEnded("2026-12-10T02:59:59Z", NOW)).toBe(true);
    expect(hasEnded("2026-12-10T03:00:00Z", NOW)).toBe(true);
    expect(hasEnded("2026-12-10T03:00:01Z", NOW)).toBe(false);
  });

  it("feedback opens after the slot ends, never for a cancelled meeting", () => {
    expect(canGiveFeedback({ status: "scheduled", endsAt: "2026-12-10T02:00:00Z" }, NOW)).toBe(true);
    expect(canGiveFeedback({ status: "held", endsAt: "2026-12-10T02:00:00Z" }, NOW)).toBe(true);
    expect(canGiveFeedback({ status: "no_show", endsAt: "2026-12-10T02:00:00Z" }, NOW)).toBe(true);
    expect(canGiveFeedback({ status: "scheduled", endsAt: "2026-12-10T04:00:00Z" }, NOW)).toBe(false);
    expect(canGiveFeedback({ status: "cancelled", endsAt: "2026-12-10T02:00:00Z" }, NOW)).toBe(false);
  });
});

describe("answeredOutcome", () => {
  it("is held when anyone says it happened, no_show when answers exist and nobody does, else null", () => {
    expect(answeredOutcome([])).toBeNull();
    expect(answeredOutcome([null, undefined])).toBeNull();
    expect(answeredOutcome([true])).toBe("held");
    expect(answeredOutcome([false])).toBe("no_show");
    expect(answeredOutcome([true, false])).toBe("held");
    expect(answeredOutcome([false, null])).toBe("no_show");
    expect(answeredOutcome([false, false])).toBe("no_show");
  });
});

describe("nextStatus: the same cases as supabase/tests/meeting_feedback.test.sql", () => {
  it("the first answer decides a scheduled meeting", () => {
    expect(nextStatus("scheduled", [], [true])).toBe("held");
    expect(nextStatus("scheduled", [], [false])).toBe("no_show");
  });

  it("another attendee saying no does not undo a yes", () => {
    expect(nextStatus("held", [true], [true, false])).toBe("held");
  });

  it("two noes after a yes and a no go back to no_show; a correction makes it held again", () => {
    expect(nextStatus("no_show", [false], [false, true])).toBe("held"); // one says no, the other yes
    expect(nextStatus("held", [false, true], [false, false])).toBe("no_show"); // the yes becomes a no
    expect(nextStatus("no_show", [false, false], [true, false])).toBe("held");
  });

  it("an organizer's mark stands", () => {
    expect(nextStatus("no_show", [], [true])).toBe("no_show"); // organizer marked no_show, nobody answered yet
    expect(nextStatus("no_show", [true], [false])).toBe("no_show"); // attendees said held, organizer corrected to no_show
    expect(nextStatus("held", [], [false])).toBe("held"); // organizer marked held
  });

  it("answering the same again changes nothing", () => {
    expect(nextStatus("held", [true], [true])).toBe("held");
    expect(nextStatus("no_show", [false], [false])).toBe("no_show");
  });

  it("a cancelled meeting never moves", () => {
    expect(nextStatus("cancelled", [], [true])).toBe("cancelled");
  });
});

describe("splitUpcomingPast", () => {
  const m = (id: string, status: "scheduled" | "cancelled" | "held" | "no_show", endsAt: string) => ({ id, status, endsAt });

  it("keeps scheduled meetings that have not ended as upcoming and everything over as past", () => {
    const { upcoming, past } = splitUpcomingPast(
      [
        m("future", "scheduled", "2026-12-10T04:00:00Z"),
        m("over", "scheduled", "2026-12-10T02:00:00Z"),
        m("held", "held", "2026-12-10T02:00:00Z"),
        m("no-show", "no_show", "2026-12-09T02:00:00Z"),
        m("marked early", "held", "2026-12-10T04:00:00Z"),
        m("cancelled", "cancelled", "2026-12-10T02:00:00Z"),
      ],
      NOW,
    );
    expect(upcoming.map((x) => x.id)).toEqual(["future"]);
    expect(past.map((x) => x.id)).toEqual(["over", "held", "no-show", "marked early"]);
  });
});

describe("outcomeLabel", () => {
  it("uses words attendees understand", () => {
    expect(outcomeLabel("scheduled")).toBe("Not marked yet");
    expect(outcomeLabel("held")).toBe("Held");
    expect(outcomeLabel("no_show")).toBe("Did not happen");
    expect(outcomeLabel("cancelled")).toBe("Cancelled");
  });
});

describe("saveFeedbackInput", () => {
  it("turns the yes/no answer into a boolean and trims the note", () => {
    const parsed = saveFeedbackInput.parse({ meetingId: MEETING, useful: "yes", note: "  Good intro.\r\n " });
    expect(parsed).toEqual({ meetingId: MEETING, useful: true, note: "Good intro." });
    expect(saveFeedbackInput.parse({ meetingId: MEETING, useful: "no", note: "" })).toEqual({ meetingId: MEETING, useful: false, note: null });
  });

  it("needs an answer and a real meeting id", () => {
    expect(saveFeedbackInput.safeParse({ meetingId: MEETING, useful: "", note: "" }).error?.issues[0]?.message).toBe("Choose Useful or Not useful.");
    expect(saveFeedbackInput.safeParse({ meetingId: "nope", useful: "yes", note: "" }).success).toBe(false);
  });

  it("allows exactly 1,000 characters (counted as characters, not UTF-16 units) and no more", () => {
    expect(saveFeedbackInput.safeParse({ meetingId: MEETING, useful: "yes", note: "x".repeat(FEEDBACK_NOTE_MAX_LENGTH) }).success).toBe(true);
    expect(saveFeedbackInput.safeParse({ meetingId: MEETING, useful: "yes", note: "😀".repeat(FEEDBACK_NOTE_MAX_LENGTH) }).success).toBe(true);
    const tooLong = saveFeedbackInput.safeParse({ meetingId: MEETING, useful: "yes", note: "x".repeat(FEEDBACK_NOTE_MAX_LENGTH + 1) });
    expect(tooLong.success).toBe(false);
    expect(tooLong.error?.issues[0]?.message).toBe("Notes can be up to 1,000 characters.");
  });

  it("drops control characters and keeps markup as plain text", () => {
    const note = `<script>alert(1)</script>\u0000 **bold**`;
    expect(saveFeedbackInput.parse({ meetingId: MEETING, useful: "yes", note }).note).toBe("<script>alert(1)</script> **bold**");
  });
});

describe("happenedInput", () => {
  it("accepts yes and no only", () => {
    expect(happenedInput.parse({ meetingId: MEETING, happened: "yes" }).happened).toBe(true);
    expect(happenedInput.parse({ meetingId: MEETING, happened: "no" }).happened).toBe(false);
    expect(happenedInput.safeParse({ meetingId: MEETING, happened: "maybe" }).success).toBe(false);
    expect(happenedInput.safeParse({ meetingId: MEETING }).success).toBe(false);
  });
});

describe("feedbackErrorMessage", () => {
  it("explains each business error in words and never passes database text through", () => {
    expect(feedbackErrorMessage({ code: "NW016" })).toBe(NETWORKING_ERRORS.NW016);
    expect(feedbackErrorMessage({ code: "NW004" })).toMatch(/cancelled/);
    expect(feedbackErrorMessage({ code: "NW003" })).toMatch(/took part in/);
    expect(feedbackErrorMessage({ code: "23514" })).toMatch(/1,000 characters/);
    expect(feedbackErrorMessage({ code: "XX000", message: 'relation "networking.meeting_feedback"' } as { code: string })).toBe(
      "Something went wrong. Please try again.",
    );
    expect(feedbackErrorMessage(null)).toBe("Something went wrong. Please try again.");
  });
});

describe("organizer summary", () => {
  const row = {
    meetings_ended: 12,
    meetings_held: 8,
    meetings_no_show: 2,
    meetings_unmarked: 2,
    ratings: 10,
    ratings_useful: 7,
    ratings_not_useful: 3,
  };

  it("maps the database row", () => {
    expect(toOutcomeSummary(row)).toEqual({ ended: 12, held: 8, noShow: 2, unmarked: 2, ratings: 10, useful: 7, notUseful: 3 });
    expect(parseOutcomeSummary([row])).toEqual(toOutcomeSummary(row));
  });

  it("rejects anything that is not one row of numbers", () => {
    expect(() => parseOutcomeSummary(null)).toThrow();
    expect(() => parseOutcomeSummary([])).toThrow();
    expect(() => parseOutcomeSummary([{ ...row, meetings_held: "8" }])).toThrow();
  });

  it("gives the useful percentage only when the split is shown", () => {
    expect(usefulPercent(toOutcomeSummary(row))).toBe(70);
    expect(usefulPercent(toOutcomeSummary({ ...row, ratings: 3, ratings_useful: 2, ratings_not_useful: 1 }))).toBe(66.7);
    expect(usefulPercent(toOutcomeSummary({ ...row, ratings: 2, ratings_useful: null, ratings_not_useful: null }))).toBeNull();
    expect(usefulPercent(toOutcomeSummary({ ...row, ratings: 0, ratings_useful: null, ratings_not_useful: null }))).toBeNull();
  });

  it("withholds the split below the same threshold as the database", () => {
    expect(MIN_RATINGS_FOR_SPLIT).toBe(3);
  });
});
