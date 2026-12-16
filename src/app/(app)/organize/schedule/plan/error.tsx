"use client";

import { RouteError } from "@/components/error-state";

/** Shown when the table plan cannot load (for example the database is unreachable). */
export default function TablePlanError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="Could not load the table plan"
      description="Something went wrong while loading this page. Check your connection and try again."
    />
  );
}
