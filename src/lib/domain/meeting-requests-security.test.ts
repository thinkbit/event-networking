import { describe, expect, it } from "vitest";

import {
  answerRequestInput,
  cancelMeetingInput,
  messageCharsLeft,
  noticeFor,
  parseStatusFilter,
  proposeTimeInput,
  REQUEST_MESSAGE_MAX,
  requestErrorMessage,
  sendRequestInput,
} from "./meeting-requests";
import { NETWORKING_ERRORS } from "./errors";

const ID = "c0000000-0000-4000-8000-000000000001";
const SLOT = "10000000-0000-4000-8000-000000000001";

describe("message length counts characters like the database (code points)", () => {
  // Postgres char_length() counts code points; String.length counts UTF-16 units, so an emoji is 2.
  it("accepts 300 emoji: 300 characters for the database, 600 UTF-16 units for JavaScript", () => {
    const message = "😀".repeat(REQUEST_MESSAGE_MAX);
    expect(message.length).toBe(600);
    expect(messageCharsLeft(message)).toBe(0);
    expect(sendRequestInput.safeParse({ toAttendeeId: ID, slotId: SLOT, message }).success).toBe(true);
    expect(proposeTimeInput.safeParse({ meetingId: ID, slotId: SLOT, message }).success).toBe(true);
  });

  it("rejects 301 emoji, and 301 ordinary characters", () => {
    for (const message of ["😀".repeat(REQUEST_MESSAGE_MAX + 1), "x".repeat(REQUEST_MESSAGE_MAX + 1)]) {
      const parsed = sendRequestInput.safeParse({ toAttendeeId: ID, slotId: SLOT, message });
      expect(parsed.success).toBe(false);
      expect(proposeTimeInput.safeParse({ meetingId: ID, slotId: SLOT, message }).success).toBe(false);
    }
  });

  it("agrees with the counter shown to the user for the same text", () => {
    for (const message of ["", "Sample hello", "Kumusta po 👋", "😀".repeat(150), "ñ".repeat(300), "a".repeat(300)]) {
      const parsed = sendRequestInput.safeParse({ toAttendeeId: ID, slotId: SLOT, message });
      expect(parsed.success).toBe(messageCharsLeft(message) >= 0);
    }
  });
});

describe("noticeFor (the ?result= banner)", () => {
  const notices = { sent: "Request sent.", cancelled: "Cancelled." };

  it("returns the text of a known key", () => {
    expect(noticeFor(notices, "sent")).toBe("Request sent.");
  });

  it("returns nothing for an unknown key, a missing one or a non-string", () => {
    expect(noticeFor(notices, "nope")).toBeUndefined();
    expect(noticeFor(notices, undefined)).toBeUndefined();
    expect(noticeFor(notices, ["sent", "cancelled"])).toBeUndefined();
    expect(noticeFor(notices, "")).toBeUndefined();
  });

  it.each(["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf", "prototype"])(
    "never answers with something inherited from Object (?result=%s)",
    (key) => {
      expect(noticeFor(notices, key)).toBeUndefined();
    },
  );
});

describe("zod input of every action", () => {
  const hostile = ["", " ", "1 or 1=1", "'; drop table networking.meetings; --", "<script>alert(1)</script>", "../../etc/passwd", "null", "undefined", "0", "x".repeat(5000)];

  it.each(hostile)("rejects %j as a request id, a meeting id, a recipient and a slot", (value) => {
    expect(answerRequestInput.safeParse({ requestId: value }).success).toBe(false);
    expect(cancelMeetingInput.safeParse({ meetingId: value }).success).toBe(false);
    expect(sendRequestInput.safeParse({ toAttendeeId: value, slotId: SLOT, message: "" }).success).toBe(false);
    expect(sendRequestInput.safeParse({ toAttendeeId: ID, slotId: value, message: "" }).success).toBe(false);
    expect(proposeTimeInput.safeParse({ meetingId: value, slotId: SLOT, message: "" }).success).toBe(false);
    expect(proposeTimeInput.safeParse({ meetingId: ID, slotId: value, message: "" }).success).toBe(false);
  });

  it("rejects a missing field and a non-string message", () => {
    expect(answerRequestInput.safeParse({}).success).toBe(false);
    expect(sendRequestInput.safeParse({ toAttendeeId: ID, slotId: SLOT }).success).toBe(false);
    expect(sendRequestInput.safeParse({ toAttendeeId: ID, slotId: SLOT, message: 5 }).success).toBe(false);
    expect(sendRequestInput.safeParse({ toAttendeeId: ID, slotId: SLOT, message: ["a"] }).success).toBe(false);
  });

  it("strips fields that are not part of the input, so nothing extra can be forwarded", () => {
    const parsed = sendRequestInput.parse({ toAttendeeId: ID, slotId: SLOT, message: "hi", fromAttendeeId: "x", locationId: "y", status: "accepted" });
    expect(Object.keys(parsed).sort()).toEqual(["message", "slotId", "toAttendeeId"]);
    expect(Object.keys(answerRequestInput.parse({ requestId: ID, locationId: "y" }))).toEqual(["requestId"]);
    expect(Object.keys(proposeTimeInput.parse({ meetingId: ID, slotId: SLOT, message: "", locationId: "y" })).sort()).toEqual(["meetingId", "message", "slotId"]);
  });

  it("keeps HTML as it is: it is stored as text and shown as text, never interpreted", () => {
    const message = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
    expect(sendRequestInput.parse({ toAttendeeId: ID, slotId: SLOT, message }).message).toBe(message);
  });
});

describe("status filter from the URL", () => {
  it.each([["pending", "pending"], ["accepted", "accepted"], [undefined, null], ["", null], ["all", null], ["__proto__", null], ["constructor", null], ["PENDING", null]])(
    "parses %j as %j",
    (value, expected) => {
      expect(parseStatusFilter(value as string | undefined)).toBe(expected);
    },
  );

  it("treats a repeated parameter as no filter", () => {
    expect(parseStatusFilter(["pending", "accepted"] as unknown as string)).toBeNull();
  });
});

describe("requestErrorMessage never shows what the database said", () => {
  it.each([
    [{ code: "XX000", message: 'relation "networking.meetings" does not exist' }],
    [{ code: "42P01", message: "stack: at Object.query (/app/node_modules/pg/lib/client.js:1:1)" }],
    [{ code: "PGRST301", message: "JWT expired", details: "secret detail" }],
    [{ code: "40P01", message: "deadlock detected" }],
    [{ message: "connection refused to db.internal:5432" }],
    [{ code: null, message: "select * from auth.users" }],
    [null],
    [undefined],
  ])("hides %j behind the generic message", (error) => {
    const shown = requestErrorMessage(error as { code?: string | null } | null | undefined);
    expect(shown).toBe("Something went wrong. Please try again.");
  });

  it.each(Object.keys(NETWORKING_ERRORS) as Array<keyof typeof NETWORKING_ERRORS>)("shows the errors.ts message for %s", (code) => {
    expect(requestErrorMessage({ code })).toBe(NETWORKING_ERRORS[code]);
  });

  it("maps 42501 to the permission message and unique violations to a retry message, without the constraint name", () => {
    expect(requestErrorMessage({ code: "42501" })).toBe(NETWORKING_ERRORS.NW003);
    const unique: { code: string; message: string } = { code: "23505", message: 'duplicate key value violates unique constraint "meetings_location_slot_key"' };
    expect(requestErrorMessage(unique)).not.toMatch(/meetings_location_slot_key|duplicate/);
  });
});
