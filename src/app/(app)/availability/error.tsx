"use client";

import { RouteError } from "@/components/error-state";

/** Shown when the availability page cannot load (for example the database is unreachable). */
export default function AvailabilityError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="Could not load your availability"
      description="Something went wrong while loading your time slots. Check your connection and try again."
    />
  );
}
