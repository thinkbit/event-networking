"use client";

import { RouteError } from "@/components/error-state";

/** Shown when the request limits page cannot load (for example the database is unreachable). */
export default function RequestLimitsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="Could not load this page"
      description="Something went wrong while loading this page. Check your connection and try again. Nothing was changed."
    />
  );
}
