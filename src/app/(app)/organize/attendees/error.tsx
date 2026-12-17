"use client";

import { RouteError } from "@/components/error-state";

/** Shown when the attendees page fails to load. */
export default function AttendeesError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="Could not load attendees"
      description="We could not load this event's join code and invite list. Check your connection and try again."
    />
  );
}
