"use client";

import { RouteError } from "@/components/error-state";

/** Shown when the Groups & rules page fails to load. */
export default function GroupsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="Could not load groups and rules"
      description="We could not load this event's groups. Check your connection and try again. Nothing was changed."
    />
  );
}
