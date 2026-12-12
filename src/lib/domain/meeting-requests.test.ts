import { describe, expect, it } from "vitest";

import {
  answerRequestInput,
  cancelMeetingInput,
  canAnswer,
  canWithdraw,
  effectiveStatus,
  filterByStatus,
  parseStatusFilter,
  proposeTimeInput,
  requestsHref,
  slotHasPassed,
  statusCounts,
  formatDayLabel,
  freeSlots,
  groupSlotsByDay,
  messageCharsLeft,
  REQUEST_MESSAGE_MAX,
  requestErrorMessage,
  requestTimeLabel,
  sendRequestInput,
  sortRequests,
  splitRequests,
  type RequestView,
} from "./meeting-requests";
import { NETWORKING_ERRORS } from "./errors";

const TO = "c0000000-0000-4000-8000-000000000004";
const SLOT = "10000000-0000-4000-8000-000000000001";

describe("sendRequestInput", () => {
  it("accepts a request with a message and trims it", () => {
    const parsed = sendRequestInput.parse({ toAttendeeId: TO, slotId: SLOT, message: "  Sample hello  " });
    expect(parsed).toEqual({ toAttendeeId: TO, slotId: SLOT, message: "Sample hello" });
  });

  it("stores a blank message as null", () => {
    expect(sendRequestInput.parse({ toAttendeeId: TO, slotId: SLOT, message: "   " }).message).toBeNull();
    expect(sendRequestInput.parse({ toAttendeeId: TO, slotId: SLOT, message: "" }).message).toBeNull();
  });

  it("allows exactly 300 characters and rejects 301", () => {
    expect(sendRequestInput.safeParse({ toAttendeeId: TO, slotId: SLOT, message: "x".repeat(REQUEST_MESSAGE_MAX) }).success).toBe(true);
    const over = sendRequestInput.safeParse({ toAttendeeId: TO, slotId: SLOT, message: "x".repeat(REQUEST_MESSAGE_MAX + 1) });
    expect(over.success).toBe(false);
    expect(over.error?.issues[0]?.message).toBe("Keep the message to 300 characters or fewer.");
  });

  it("measures the limit after trimming, so padding does not count", () => {
    const padded = ` ${"x".repeat(REQUEST_MESSAGE_MAX)} `;
    expect(sendRequestInput.safeParse({ toAttendeeId: TO, slotId: SLOT, message: padded }).success).toBe(true);
  });

  it.each([
    ["no person", { slotId: SLOT, message: "" }],
    ["a person that is not a uuid", { toAttendeeId: "1 or 1=1", slotId: SLOT, message: "" }],
    ["no slot", { toAttendeeId: TO, message: "" }],
    ["a slot that is not a uuid", { toAttendeeId: TO, slotId: "09:00", message: "" }],
    ["no message field", { toAttendeeId: TO, slotId: SLOT }],
  ])("rejects %s", (_name, input) => {
    expect(sendRequestInput.safeParse(input).success).toBe(false);
  });

  it("asks for a slot in plain words", () => {
    const result = sendRequestInput.safeParse({ toAttendeeId: TO, slotId: "", message: "" });
    expect(result.error?.issues[0]?.message).toBe("Pick a time slot.");
  });

  it("drops fields it does not know (nobody can post a sender or an event)", () => {
    const parsed = sendRequestInput.parse({ toAttendeeId: TO, slotId: SLOT, message: "", fromAttendeeId: "x", eventId: "y" });
    expect(Object.keys(parsed).sort()).toEqual(["message", "slotId", "toAttendeeId"]);
  });
});

describe("answerRequestInput", () => {
  it("needs a request uuid", () => {
    expect(answerRequestInput.safeParse({ requestId: SLOT }).success).toBe(true);
    expect(answerRequestInput.safeParse({ requestId: "abc" }).success).toBe(false);
    expect(answerRequestInput.safeParse({}).success).toBe(false);
  });
});

describe("messageCharsLeft", () => {
  it("counts down from 300 and goes negative over the limit", () => {
    expect(messageCharsLeft("")).toBe(300);
    expect(messageCharsLeft("  hello  ")).toBe(295);
    expect(messageCharsLeft("x".repeat(310))).toBe(-10);
  });

  it("counts an emoji as one character, like the database", () => {
    expect(messageCharsLeft("👋")).toBe(299);
  });
});

describe("requestErrorMessage", () => {
  it("explains a duplicate request", () => {
    expect(requestErrorMessage({ code: "23505" })).toMatch(/already asked/);
  });

  it("explains an invalid time or a too-long message", () => {
    expect(requestErrorMessage({ code: "22023" })).toMatch(/300 characters/);
    expect(requestErrorMessage({ code: "23514" })).toMatch(/300 characters/);
  });

  it("maps business codes to their messages", () => {
    expect(requestErrorMessage({ code: "NW001" })).toBe(NETWORKING_ERRORS.NW001);
    expect(requestErrorMessage({ code: "NW002" })).toBe(NETWORKING_ERRORS.NW002);
    expect(requestErrorMessage({ code: "NW003" })).toBe(NETWORKING_ERRORS.NW003);
    expect(requestErrorMessage({ code: "NW004" })).toBe(NETWORKING_ERRORS.NW004);
  });

  it("does not leak details of anything else", () => {
    expect(requestErrorMessage({ code: "XX000" })).toBe("Something went wrong. Please try again.");
    expect(requestErrorMessage(null)).toBe("Something went wrong. Please try again.");
  });
});

// Dec 10 2026, 09:00-09:45 in Asia/Manila (UTC+8) = 01:00-01:45 UTC, three 15-minute slots.
const slot = (id: string, start: string, end: string) => ({ id, startsAt: start, endsAt: end });
const S1 = slot("s1", "2026-12-10T01:00:00Z", "2026-12-10T01:15:00Z");
const S2 = slot("s2", "2026-12-10T01:15:00Z", "2026-12-10T01:30:00Z");
const S3 = slot("s3", "2026-12-10T01:30:00Z", "2026-12-10T01:45:00Z");
const NEXT_DAY = slot("s4", "2026-12-11T05:00:00Z", "2026-12-11T05:15:00Z");

describe("freeSlots", () => {
  it("leaves out slots that are busy for either person", () => {
    expect(freeSlots([S1, S2, S3], { busyIds: ["s2"] }).map((s) => s.id)).toEqual(["s1", "s3"]);
    expect(freeSlots([S1, S2, S3], { busyIds: new Set(["s1", "s3"]) }).map((s) => s.id)).toEqual(["s2"]);
  });

  it("leaves out slots already requested from this person", () => {
    expect(freeSlots([S1, S2], { busyIds: [], requestedIds: ["s1"] }).map((s) => s.id)).toEqual(["s2"]);
  });

  it("leaves out slots that are over, and keeps the one in progress", () => {
    const now = new Date("2026-12-10T01:20:00Z");
    expect(freeSlots([S1, S2, S3], { busyIds: [], now }).map((s) => s.id)).toEqual(["s2", "s3"]);
  });

  it("sorts by start time", () => {
    expect(freeSlots([NEXT_DAY, S3, S1], { busyIds: [] }).map((s) => s.id)).toEqual(["s1", "s3", "s4"]);
  });

  it("returns an empty list when nothing is free", () => {
    expect(freeSlots([S1], { busyIds: ["s1"] })).toEqual([]);
    expect(freeSlots([], { busyIds: [] })).toEqual([]);
  });
});

describe("groupSlotsByDay", () => {
  it("groups by the event's local day with local time labels", () => {
    const days = groupSlotsByDay([S1, S2, NEXT_DAY], "Asia/Manila");
    expect(days.map((d) => d.day)).toEqual(["2026-12-10", "2026-12-11"]);
    expect(days[0]?.label).toBe("Thu 10 Dec");
    expect(days[0]?.slots.map((s) => s.label)).toEqual(["9:00–9:15 AM", "9:15–9:30 AM"]);
    expect(days[1]?.slots.map((s) => s.label)).toEqual(["1:00–1:15 PM"]);
  });

  it("puts a late-evening UTC slot on the next local day", () => {
    const late = slot("late", "2026-12-10T17:00:00Z", "2026-12-10T17:15:00Z"); // 01:00 on Dec 11 in Manila
    expect(groupSlotsByDay([late], "Asia/Manila")[0]?.day).toBe("2026-12-11");
    expect(groupSlotsByDay([late], "UTC")[0]?.day).toBe("2026-12-10");
  });

  it("returns nothing for no slots", () => {
    expect(groupSlotsByDay([])).toEqual([]);
  });
});

describe("formatDayLabel", () => {
  it("formats a calendar date without shifting it", () => {
    expect(formatDayLabel("2026-12-10")).toBe("Thu 10 Dec");
    expect(formatDayLabel("2027-01-01")).toBe("Fri 1 Jan");
  });
});

const request = (overrides: Partial<RequestView>): RequestView => ({
  id: "r",
  fromAttendeeId: "a",
  toAttendeeId: "b",
  slotId: "s1",
  message: null,
  status: "pending",
  createdAt: "2026-12-09T00:00:00Z",
  otherId: "b",
  otherName: "Sample Attendee 02",
  direction: "sent",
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

describe("canAnswer", () => {
  it("only the receiver of a pending request can answer", () => {
    expect(canAnswer({ direction: "received", status: "pending" })).toBe(true);
    expect(canAnswer({ direction: "sent", status: "pending" })).toBe(false);
    for (const status of ["accepted", "declined", "cancelled", "expired"] as const) {
      expect(canAnswer({ direction: "received", status })).toBe(false);
    }
  });
});

describe("sortRequests and splitRequests", () => {
  it("lists pending first (soonest slot first), then answered ones (latest slot first)", () => {
    const sorted = sortRequests([
      request({ id: "old-declined", status: "declined", startsAt: "2026-12-10T01:00:00Z" }),
      request({ id: "later-pending", status: "pending", startsAt: "2026-12-10T03:00:00Z" }),
      request({ id: "new-accepted", status: "accepted", startsAt: "2026-12-10T05:00:00Z" }),
      request({ id: "soon-pending", status: "pending", startsAt: "2026-12-10T02:00:00Z" }),
    ]);
    expect(sorted.map((r) => r.id)).toEqual(["soon-pending", "later-pending", "new-accepted", "old-declined"]);
  });

  it("breaks ties by newest request first and does not change its input", () => {
    const input = [
      request({ id: "first", createdAt: "2026-12-09T01:00:00Z" }),
      request({ id: "second", createdAt: "2026-12-09T02:00:00Z" }),
    ];
    expect(sortRequests(input).map((r) => r.id)).toEqual(["second", "first"]);
    expect(input.map((r) => r.id)).toEqual(["first", "second"]);
  });

  it("splits into Inbox and Sent and counts what waits for the receiver", () => {
    const { inbox, sent, pendingInbox } = splitRequests([
      request({ id: "in-1", direction: "received", status: "pending" }),
      request({ id: "in-2", direction: "received", status: "declined" }),
      request({ id: "out-1", direction: "sent", status: "pending" }),
    ]);
    expect(inbox.map((r) => r.id)).toEqual(["in-1", "in-2"]);
    expect(sent.map((r) => r.id)).toEqual(["out-1"]);
    expect(pendingInbox).toBe(1);
  });
});

describe("requestTimeLabel", () => {
  it("shows the day and the slot in the event time zone", () => {
    expect(requestTimeLabel(request({}), "Asia/Manila")).toBe("Thu 10 Dec, 9:00–9:15 AM");
  });
});

describe("proposeTimeInput and cancelMeetingInput", () => {
  const MEETING = "20000000-0000-4000-8000-000000000001";

  it("accepts a proposal with a trimmed message and stores a blank one as null", () => {
    expect(proposeTimeInput.parse({ meetingId: MEETING, slotId: SLOT, message: "  Later?  " })).toEqual({ meetingId: MEETING, slotId: SLOT, message: "Later?" });
    expect(proposeTimeInput.parse({ meetingId: MEETING, slotId: SLOT, message: " " }).message).toBeNull();
  });

  it("applies the 300-character limit", () => {
    expect(proposeTimeInput.safeParse({ meetingId: MEETING, slotId: SLOT, message: "x".repeat(300) }).success).toBe(true);
    expect(proposeTimeInput.safeParse({ meetingId: MEETING, slotId: SLOT, message: "x".repeat(301) }).success).toBe(false);
  });

  it.each([
    ["no meeting", { slotId: SLOT, message: "" }],
    ["a meeting that is not a uuid", { meetingId: "1 or 1=1", slotId: SLOT, message: "" }],
    ["no slot", { meetingId: MEETING, message: "" }],
    ["a slot that is not a uuid", { meetingId: MEETING, slotId: "09:00", message: "" }],
  ])("rejects a proposal with %s", (_name, input) => {
    expect(proposeTimeInput.safeParse(input).success).toBe(false);
  });

  it("drops fields it does not know", () => {
    const parsed = proposeTimeInput.parse({ meetingId: MEETING, slotId: SLOT, message: "", toAttendeeId: "x", fromAttendeeId: "y" });
    expect(Object.keys(parsed).sort()).toEqual(["meetingId", "message", "slotId"]);
  });

  it("cancelling needs only a meeting uuid", () => {
    expect(cancelMeetingInput.safeParse({ meetingId: MEETING }).success).toBe(true);
    expect(cancelMeetingInput.safeParse({ meetingId: "abc" }).success).toBe(false);
    expect(cancelMeetingInput.safeParse({}).success).toBe(false);
  });
});

describe("effectiveStatus", () => {
  const NOW = new Date("2026-12-10T02:00:00Z");
  const over = "2026-12-10T01:15:00Z";
  const ahead = "2026-12-10T03:15:00Z";

  it("shows a pending request for a slot that has passed as expired", () => {
    expect(effectiveStatus({ status: "pending", endsAt: over, meetingStatus: null }, NOW)).toBe("expired");
    expect(effectiveStatus({ status: "pending", endsAt: NOW.toISOString(), meetingStatus: null }, NOW)).toBe("expired");
  });

  it("keeps a pending request for a slot that is still ahead (or in progress) pending", () => {
    expect(effectiveStatus({ status: "pending", endsAt: ahead, meetingStatus: null }, NOW)).toBe("pending");
  });

  it("does not turn answered requests into expired ones", () => {
    for (const status of ["accepted", "declined", "cancelled"] as const) {
      expect(effectiveStatus({ status, endsAt: over, meetingStatus: null }, NOW)).toBe(status);
    }
  });

  it("keeps expired as expired", () => {
    expect(effectiveStatus({ status: "expired", endsAt: ahead, meetingStatus: null }, NOW)).toBe("expired");
  });

  it("shows an accepted request whose meeting was cancelled as cancelled", () => {
    expect(effectiveStatus({ status: "accepted", endsAt: ahead, meetingStatus: "cancelled" }, NOW)).toBe("cancelled");
    expect(effectiveStatus({ status: "accepted", endsAt: ahead, meetingStatus: "scheduled" }, NOW)).toBe("accepted");
    expect(effectiveStatus({ status: "accepted", endsAt: over, meetingStatus: "held" }, NOW)).toBe("accepted");
  });
});

describe("slotHasPassed", () => {
  it("is true once the slot has ended", () => {
    const now = new Date("2026-12-10T01:15:00Z");
    expect(slotHasPassed("2026-12-10T01:15:00Z", now)).toBe(true);
    expect(slotHasPassed("2026-12-10T01:15:01Z", now)).toBe(false);
  });
});

describe("status filters", () => {
  it("parses a valid status and treats anything else as all", () => {
    expect(parseStatusFilter("pending")).toBe("pending");
    expect(parseStatusFilter(" expired ")).toBe("expired");
    for (const bad of ["PENDING", "scheduled", "", "pending&x=1", "1 or 1=1", undefined, ["pending"]]) {
      expect(parseStatusFilter(bad as string | string[] | undefined)).toBeNull();
    }
  });

  it("filters by status and keeps everything for no filter", () => {
    const list = [request({ id: "a", status: "pending" }), request({ id: "b", status: "declined" }), request({ id: "c", status: "pending" })];
    expect(filterByStatus(list, "pending").map((r) => r.id)).toEqual(["a", "c"]);
    expect(filterByStatus(list, "expired")).toEqual([]);
    expect(filterByStatus(list, null)).toHaveLength(3);
  });

  it("counts every status, including zeros", () => {
    const counts = statusCounts([request({ status: "pending" }), request({ status: "pending" }), request({ status: "cancelled" })]);
    expect(counts).toEqual({ pending: 2, accepted: 0, declined: 0, cancelled: 1, expired: 0 });
  });

  it("builds the filter links", () => {
    expect(requestsHref(null)).toBe("/requests");
    expect(requestsHref("accepted")).toBe("/requests?status=accepted");
  });
});

describe("canWithdraw", () => {
  it("only the sender of a pending request can withdraw it", () => {
    expect(canWithdraw({ direction: "sent", status: "pending" })).toBe(true);
    expect(canWithdraw({ direction: "received", status: "pending" })).toBe(false);
    for (const status of ["accepted", "declined", "cancelled", "expired"] as const) {
      expect(canWithdraw({ direction: "sent", status })).toBe(false);
    }
  });
});
