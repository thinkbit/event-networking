import { describe, expect, it } from "vitest";

import {
  blockInput,
  ORGANIZER_NOTE_MAX,
  parseStatusFilter,
  REPORT_NOTE_MAX,
  REPORT_REASON_LABELS,
  REPORT_REASONS,
  reportInput,
  reviewInput,
} from "./reports";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const PERSON = "c0000000-0000-4000-8000-000000000005";
const REPORT = "d0000000-0000-4000-8000-000000000001";

describe("report reasons", () => {
  it("lists the five reasons the database allows, each with a label and description", () => {
    expect([...REPORT_REASONS]).toEqual(["spam", "inappropriate", "harassment", "fake_profile", "other"]);
    for (const reason of REPORT_REASONS) {
      expect(REPORT_REASON_LABELS[reason].label.length).toBeGreaterThan(0);
      expect(REPORT_REASON_LABELS[reason].description.length).toBeGreaterThan(0);
    }
  });
});

describe("blockInput", () => {
  it("accepts two ids and rejects anything else", () => {
    expect(blockInput.safeParse({ eventId: EVENT, attendeeId: PERSON }).success).toBe(true);
    expect(blockInput.safeParse({ eventId: EVENT, attendeeId: "nope" }).success).toBe(false);
    expect(blockInput.safeParse({ eventId: EVENT }).success).toBe(false);
  });
});

describe("reportInput", () => {
  const base = { eventId: EVENT, attendeeId: PERSON, reason: "spam" as const };

  it("accepts a reason without a note and stores no note", () => {
    const parsed = reportInput.parse(base);
    expect(parsed.note).toBeNull();
  });

  it("trims the note, normalizes line breaks and turns a blank note into null", () => {
    expect(reportInput.parse({ ...base, note: "  line one\r\nline two  " }).note).toBe("line one\nline two");
    expect(reportInput.parse({ ...base, note: "   " }).note).toBeNull();
    expect(reportInput.parse({ ...base, note: null }).note).toBeNull();
  });

  it("rejects an unknown or missing reason with a clear message", () => {
    const unknown = reportInput.safeParse({ ...base, reason: "rude" });
    expect(unknown.success).toBe(false);
    expect(unknown.error?.issues[0].message).toBe("Choose a reason.");
    expect(reportInput.safeParse({ eventId: EVENT, attendeeId: PERSON }).success).toBe(false);
  });

  it("limits the note length and rejects control characters", () => {
    expect(reportInput.safeParse({ ...base, note: "x".repeat(REPORT_NOTE_MAX) }).success).toBe(true);
    expect(reportInput.safeParse({ ...base, note: "x".repeat(REPORT_NOTE_MAX + 1) }).success).toBe(false);
    expect(reportInput.safeParse({ ...base, note: "bad\u0000text" }).success).toBe(false);
  });
});

describe("reviewInput", () => {
  const base = { reportId: REPORT, status: "dismissed" as const, removeAttendee: false };

  it("accepts dismiss and actioned, with or without a note", () => {
    expect(reviewInput.parse(base).note).toBeNull();
    expect(reviewInput.parse({ ...base, status: "actioned", note: " Spoke to them. " }).note).toBe("Spoke to them.");
  });

  it("does not accept open as a review outcome", () => {
    expect(reviewInput.safeParse({ ...base, status: "open" }).success).toBe(false);
  });

  it("allows removal only together with actioned", () => {
    expect(reviewInput.safeParse({ ...base, status: "actioned", removeAttendee: true }).success).toBe(true);
    const dismissed = reviewInput.safeParse({ ...base, removeAttendee: true });
    expect(dismissed.success).toBe(false);
    expect(dismissed.error?.issues[0].path).toEqual(["removeAttendee"]);
  });

  it("limits the organizer note", () => {
    expect(reviewInput.safeParse({ ...base, note: "x".repeat(ORGANIZER_NOTE_MAX) }).success).toBe(true);
    expect(reviewInput.safeParse({ ...base, note: "x".repeat(ORGANIZER_NOTE_MAX + 1) }).success).toBe(false);
  });
});

describe("parseStatusFilter", () => {
  it("defaults to open and accepts the known statuses and all", () => {
    expect(parseStatusFilter(undefined)).toBe("open");
    expect(parseStatusFilter("bogus")).toBe("open");
    expect(parseStatusFilter("dismissed")).toBe("dismissed");
    expect(parseStatusFilter("actioned")).toBe("actioned");
    expect(parseStatusFilter("all")).toBe("all");
  });
});
