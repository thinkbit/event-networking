"use client";

import { RouteError } from "@/components/error-state";

/** Error state of /recommendations and /recommendations/saved (for example the database is unreachable). */
export default function RecommendationsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="We could not load your recommendations"
      description="Check your connection and try again. Your saved and skipped people are not lost."
    />
  );
}
