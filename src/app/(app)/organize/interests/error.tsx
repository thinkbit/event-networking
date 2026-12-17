"use client";

import { RouteError } from "@/components/error-state";

/** Shown when the Tags page fails to load. */
export default function InterestsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="Could not load tags"
      description="We could not load this event's tags. Check your connection and try again. Nothing was changed."
    />
  );
}
