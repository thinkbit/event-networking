/**
 * Organizer booking (NET-06-5): an organizer books a meeting for two attendees in a slot.
 * Pure functions, no I/O. The database is the authority (organizer_book_meeting() checks the role,
 * both attendees, blocks, double-booking and tables: NW001, NW002, NW003, NW006); these rules only
 * give fast, clear feedback.
 */
import { z } from "zod";

import { errorMessage } from "./errors";

/** The label shown wherever an organizer-booked meeting appears (agenda, organizer table). */
export const BOOKED_BY_ORGANIZER = "Booked by organizer";

/** What the "Book a meeting" form posts. */
export const organizerBookingInput = z
  .object({
    eventId: z.uuid("That event is not valid. Refresh the page and try again."),
    attendeeA: z.uuid("Choose the first attendee."),
    attendeeB: z.uuid("Choose the second attendee."),
    slotId: z.uuid("Pick a time slot."),
  })
  .refine((value) => value.attendeeA !== value.attendeeB, {
    message: "Choose two different attendees.",
    path: ["attendeeB"],
  });

export type OrganizerBookingInput = z.infer<typeof organizerBookingInput>;

/** Message for a failed booking. Organizer wording ("one of them"), fixed text, never database text. */
export function bookingErrorMessage(error: { code?: string | null } | null | undefined): string {
  switch (error?.code) {
    case "NW001":
      return "One of them already has a meeting (or marked this time as unavailable). Pick another slot.";
    case "NW002":
      return "All meeting tables are taken in this time slot. Pick another slot or add a table.";
    case "NW003":
    case "42501":
      return "This meeting cannot be booked. Both people must have joined this event, and neither may have blocked the other.";
    case "23503":
      return errorMessage({ code: "NW005" });
    default:
      return errorMessage(error);
  }
}

/** "Booked Sample Attendee 01 and Sample Attendee 02 on Thu 10 Dec, 9:15–9:30 AM at Table 2." */
export function bookingSuccessMessage(input: { a: string; b: string; when: string; location: string | null }): string {
  return `Booked ${input.a} and ${input.b} on ${input.when}${input.location ? ` at ${input.location}` : ""}. Both will see it in their agenda.`;
}
