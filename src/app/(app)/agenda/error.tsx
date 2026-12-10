"use client";

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";

/** Shown when the agenda or the "propose a new time" page cannot load (for example the database is unreachable). */
export default function AgendaError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert">
      <EmptyState
        icon={TriangleAlert}
        title="Could not load your agenda"
        description="Something went wrong while loading your meetings. Check your connection and try again."
        headingLevel="h1"
        action={<Button onClick={() => retry()}>Try again</Button>}
      />
    </div>
  );
}
