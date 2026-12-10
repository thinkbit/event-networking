"use client";

import { RouteError } from "@/components/error-state";

/** Shown when the meetings page cannot load (for example the database is unreachable). */
export default function MeetingsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="Could not load the meetings"
      description="Something went wrong while loading this page. Check your connection and try again."
    />
  );
}
