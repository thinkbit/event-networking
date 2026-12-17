import { describe, expect, it } from "vitest";

import { NETWORKING_ERRORS } from "./errors";
import { describeLimits, hasRequestLimits, limitMessage, requestLimitsInput, toRequestLimits } from "./request-limits";
import { requestErrorMessage } from "./meeting-requests";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const parse = (perDay: string, pending: string, eventId = EVENT) =>
  requestLimitsInput.safeParse({ eventId, maxRequestsPerDay: perDay, maxPendingRequests: pending });

describe("requestLimitsInput", () => {
  it("reads whole numbers and treats a blank box as no limit", () => {
    expect(parse("5", "3").data).toEqual({ eventId: EVENT, maxRequestsPerDay: 5, maxPendingRequests: 3 });
    expect(parse("", "").data).toEqual({ eventId: EVENT, maxRequestsPerDay: null, maxPendingRequests: null });
    expect(parse("  7 ", "   ").data).toEqual({ eventId: EVENT, maxRequestsPerDay: 7, maxPendingRequests: null });
  });

  it("accepts the ends of the range and nothing outside it", () => {
    expect(parse("1", "100").success).toBe(true);
    for (const bad of ["0", "101", "-1", "1.5", "1e2", "abc", "5 requests", "０", "+5"]) {
      const result = parse(bad, "");
      expect(result.success, bad).toBe(false);
    }
  });

  it("names the box that is wrong, without repeating what was typed", () => {
    const result = parse("1000", "");
    expect(result.success).toBe(false);
    const issue = !result.success ? result.error.issues[0] : null;
    expect(issue?.path).toEqual(["maxRequestsPerDay"]);
    expect(issue?.message).toContain("Requests per day");
    expect(issue?.message).not.toContain("1000");
  });

  it("needs a valid event id", () => {
    expect(parse("5", "3", "not-a-uuid").success).toBe(false);
  });
});

describe("limits as values", () => {
  it("no row or null columns mean no limit", () => {
    expect(toRequestLimits(null)).toEqual({ maxRequestsPerDay: null, maxPendingRequests: null });
    expect(toRequestLimits({ max_requests_per_day: 4, max_pending_requests: null })).toEqual({
      maxRequestsPerDay: 4,
      maxPendingRequests: null,
    });
    expect(hasRequestLimits(toRequestLimits(null))).toBe(false);
    expect(hasRequestLimits({ maxRequestsPerDay: null, maxPendingRequests: 2 })).toBe(true);
  });

  it("describes the limits in one sentence", () => {
    expect(describeLimits({ maxRequestsPerDay: null, maxPendingRequests: null })).toMatch(/^No limits/);
    expect(describeLimits({ maxRequestsPerDay: 5, maxPendingRequests: 3 })).toBe("Up to 5 requests per day and 3 pending at once per attendee.");
    expect(describeLimits({ maxRequestsPerDay: 1, maxPendingRequests: null })).toBe("Up to 1 request per day per attendee.");
    expect(describeLimits({ maxRequestsPerDay: null, maxPendingRequests: 2 })).toBe("Up to 2 pending at once per attendee.");
  });
});

describe("limitMessage", () => {
  const limits = { maxRequestsPerDay: 5, maxPendingRequests: 3 };

  it("names the limit and its number", () => {
    expect(limitMessage("NW016", limits)).toContain("limit of 5 requests per day");
    expect(limitMessage("NW017", limits)).toContain("limit of 3 pending requests at once");
    expect(limitMessage("NW016", { maxRequestsPerDay: 1, maxPendingRequests: null })).toContain("1 request per day");
    expect(limitMessage("NW017", { maxRequestsPerDay: null, maxPendingRequests: 1 })).toContain("1 pending request at once");
  });

  it("falls back to the fixed text when the number is not known", () => {
    expect(limitMessage("NW016")).toBe(NETWORKING_ERRORS.NW016);
    expect(limitMessage("NW017", null)).toBe(NETWORKING_ERRORS.NW017);
    expect(limitMessage("NW016", { maxRequestsPerDay: null, maxPendingRequests: 3 })).toBe(NETWORKING_ERRORS.NW016);
  });

  it("answers only for the two limit codes", () => {
    expect(limitMessage("NW001", limits)).toBeNull();
    expect(limitMessage(null, limits)).toBeNull();
    expect(limitMessage(undefined)).toBeNull();
  });

  it("is what a refused request shows", () => {
    expect(requestErrorMessage({ code: "NW016" }, limits)).toContain("5 requests per day");
    expect(requestErrorMessage({ code: "NW017" }, limits)).toContain("3 pending requests");
    expect(requestErrorMessage({ code: "NW016" })).toBe(NETWORKING_ERRORS.NW016);
    // other codes are untouched by the limits
    expect(requestErrorMessage({ code: "NW001" }, limits)).toBe(NETWORKING_ERRORS.NW001);
    expect(requestErrorMessage({ code: "23505" }, limits)).toMatch(/already asked/);
  });
});
