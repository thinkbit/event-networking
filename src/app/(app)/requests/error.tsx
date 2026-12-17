"use client";

import { RouteError } from "@/components/error-state";

/** Shown when the meeting requests cannot load (for example the database is unreachable). */
export default function RequestsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="Could not load your meeting requests"
      description="Something went wrong while loading this page. Check your connection and try again."
    />
  );
}
