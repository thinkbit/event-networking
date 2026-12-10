"use client";

import { RouteError } from "@/components/error-state";

/** Error state of the matchmaking settings and the preview. */
export default function MatchmakingError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="We could not load matchmaking"
      description="Check your connection and try again. Nothing was changed."
    />
  );
}
