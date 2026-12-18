/**
 * App-wide constants. The sibling scaffolds differ mainly here.
 */
export const APP_NAME = "Event Networking";
export const APP_SHORT_NAME = "Networking";
export const APP_DESCRIPTION =
  "Attendee profiles, match recommendations, 1:1 meeting booking, chat and contact exchange for events.";

/** One line on the sign-in brand panel: what the product does, in the attendee's words. */
export const APP_TAGLINE = "Meet the right people at every event: matched, booked and on your agenda.";

/** Postgres schema that holds every table of this app (see supabase/migrations). */
export const DB_SCHEMA = "networking" as const;

/** Default event time zone (events.time_zone defaults to the same value). */
export const DEFAULT_TIME_ZONE = "Asia/Manila";
