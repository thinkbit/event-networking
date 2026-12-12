"use client";

import { RouteError } from "@/components/error-state";

/** Shown when the the booking form page cannot load (for example the database is unreachable). */
export default function BookMeetingError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="Could not load this page"
      description="Something went wrong while loading this page. Check your connection and try again. Nothing was changed."
    />
  );
}
