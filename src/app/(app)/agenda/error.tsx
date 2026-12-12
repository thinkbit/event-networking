"use client";

import { RouteError } from "@/components/error-state";

/** Shown when the agenda or the "propose a new time" page cannot load (for example the database is unreachable). */
export default function AgendaError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="Could not load your agenda"
      description="Something went wrong while loading your meetings. Check your connection and try again."
    />
  );
}
