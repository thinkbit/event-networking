import { describe, expect, it } from "vitest";

import { NETWORKING_ERRORS } from "./errors";
import { BOOKED_BY_ORGANIZER, bookingErrorMessage, bookingSuccessMessage, organizerBookingInput } from "./organizer-booking";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const A = "c0000000-0000-4000-8000-000000000001";
const B = "c0000000-0000-4000-8000-000000000002";
const SLOT = "10000000-0000-4000-8000-000000000001";

describe("organizerBookingInput", () => {
  it("accepts two different attendees and a slot", () => {
    expect(organizerBookingInput.safeParse({ eventId: EVENT, attendeeA: A, attendeeB: B, slotId: SLOT }).success).toBe(true);
  });

  it("refuses the same attendee twice and says which box to fix", () => {
    const result = organizerBookingInput.safeParse({ eventId: EVENT, attendeeA: A, attendeeB: A, slotId: SLOT });
    expect(result.success).toBe(false);
    const issue = !result.success ? result.error.issues[0] : null;
    expect(issue?.message).toBe("Choose two different attendees.");
    expect(issue?.path).toEqual(["attendeeB"]);
  });

  it.each([
    ["no first attendee", { attendeeA: "", attendeeB: B, slotId: SLOT }, "Choose the first attendee."],
    ["no second attendee", { attendeeA: A, attendeeB: "", slotId: SLOT }, "Choose the second attendee."],
    ["no slot", { attendeeA: A, attendeeB: B, slotId: "" }, "Pick a time slot."],
    ["an id that is not a uuid", { attendeeA: "1 or 1=1", attendeeB: B, slotId: SLOT }, "Choose the first attendee."],
  ])("refuses %s", (_name, fields, message) => {
    const result = organizerBookingInput.safeParse({ eventId: EVENT, ...fields });
    expect(result.success).toBe(false);
    expect(!result.success && result.error.issues[0]?.message).toBe(message);
  });
});

describe("bookingErrorMessage", () => {
  it("uses organizer wording for the booking errors", () => {
    expect(bookingErrorMessage({ code: "NW001" })).toMatch(/one of them already has a meeting/i);
    expect(bookingErrorMessage({ code: "NW002" })).toMatch(/tables are taken/i);
    expect(bookingErrorMessage({ code: "NW003" })).toMatch(/both people must have joined/i);
    expect(bookingErrorMessage({ code: "42501" })).toBe(bookingErrorMessage({ code: "NW003" }));
    expect(bookingErrorMessage({ code: "NW006" })).toBe(NETWORKING_ERRORS.NW006);
  });

  it("never shows database text", () => {
    const message = bookingErrorMessage({ code: "XX000", message: "relation networking.meetings violates constraint" } as { code: string });
    expect(message).toBe("Something went wrong. Please try again.");
    expect(bookingErrorMessage(null)).toBe("Something went wrong. Please try again.");
  });
});

describe("bookingSuccessMessage", () => {
  it("names both people, the time and the table", () => {
    expect(bookingSuccessMessage({ a: "Sample Attendee 01", b: "Sample Attendee 02", when: "Thu 10 Dec, 9:00–9:15 AM", location: "Table 1" })).toBe(
      "Booked Sample Attendee 01 and Sample Attendee 02 on Thu 10 Dec, 9:00–9:15 AM at Table 1. Both will see it in their agenda.",
    );
    expect(bookingSuccessMessage({ a: "A", b: "B", when: "Thu 10 Dec, 9:00–9:15 AM", location: null })).not.toContain(" at ");
  });

  it("the label is the one the done-when names", () => {
    expect(BOOKED_BY_ORGANIZER).toBe("Booked by organizer");
  });
});
