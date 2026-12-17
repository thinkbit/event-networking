import { describe, expect, it } from "vitest";

import { errorMessage, isNetworkingErrorCode, NETWORKING_ERRORS } from "./errors";

describe("errorMessage", () => {
  it("maps every NW code to its message", () => {
    for (const [code, message] of Object.entries(NETWORKING_ERRORS)) {
      expect(errorMessage({ code })).toBe(message);
    }
  });

  it("names the request limit that was reached (NET-06-5)", () => {
    expect(errorMessage({ code: "NW016" })).toMatch(/daily limit/i);
    expect(errorMessage({ code: "NW017" })).toMatch(/limit of pending requests/i);
  });

  it("tells an organizer why a group with people cannot be deleted (NET-03-3)", () => {
    expect(errorMessage({ code: "NW019" })).toMatch(/still has people/i);
    expect(errorMessage({ code: "NW019" })).toMatch(/move them/i);
  });

  it("tells an attendee to cancel the meeting before blocking its slot (NET-05-2)", () => {
    expect(errorMessage({ code: "NW020" })).toMatch(/cancel the meeting/i);
    expect(isNetworkingErrorCode("NW020")).toBe(true);
  });

  it("explains the onboarding answer rules (NET-03-5)", () => {
    expect(errorMessage({ code: "NW021" })).toMatch(/only one answer/i);
    expect(errorMessage({ code: "NW022" })).toMatch(/every required question/i);
    expect(isNetworkingErrorCode("NW021")).toBe(true);
    expect(isNetworkingErrorCode("NW022")).toBe(true);
  });

  it("maps permission and unique violations to safe messages", () => {
    expect(errorMessage({ code: "42501" })).toBe(NETWORKING_ERRORS.NW003);
    expect(errorMessage({ code: "23505" })).toMatch(/just taken/);
  });

  it("falls back to a generic message without leaking details", () => {
    expect(errorMessage({ code: "XX000" })).toBe("Something went wrong. Please try again.");
    expect(errorMessage(null)).toBe("Something went wrong. Please try again.");
  });

  it("recognises only known codes", () => {
    expect(isNetworkingErrorCode("NW001")).toBe(true);
    expect(isNetworkingErrorCode("NW011")).toBe(true);
    expect(isNetworkingErrorCode("NW012")).toBe(true);
    expect(isNetworkingErrorCode("NW013")).toBe(true);
    expect(isNetworkingErrorCode("NW014")).toBe(true);
    expect(isNetworkingErrorCode("NW015")).toBe(true);
    expect(isNetworkingErrorCode("NW016")).toBe(true);
    expect(isNetworkingErrorCode("NW017")).toBe(true);
    expect(isNetworkingErrorCode("NW018")).toBe(true);
    expect(isNetworkingErrorCode("NW019")).toBe(true);
    expect(isNetworkingErrorCode("NW999")).toBe(false);
    expect(isNetworkingErrorCode("toString")).toBe(false);
  });

  it("never passes database text through (SQL, constraint names, other orgs' event names)", () => {
    const leaky = {
      code: "23514",
      message: 'new row for relation "events" violates check constraint "events_dates_order"',
      details: "Failing row contains (Sample Tech Summit 2027, ...)",
      hint: "select * from networking.events",
    };
    const message = errorMessage(leaky);
    expect(message).toBe("Something went wrong. Please try again.");
    for (const word of ["relation", "constraint", "Sample Tech Summit", "select", "networking."]) {
      expect(message).not.toContain(word);
    }
    expect(errorMessage({ code: "NW006", message: "event Sample Tech Summit 2027 is draft" } as { code: string })).toBe(
      NETWORKING_ERRORS.NW006,
    );
  });
});
