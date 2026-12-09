"use client";

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";

/** Shown when the attendees page fails to load. */
export default function AttendeesError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert">
      <EmptyState
        icon={TriangleAlert}
        title="Could not load attendees"
        description="We could not load this event's join code and invite list. Check your connection and try again."
        headingLevel="h1"
        action={<Button onClick={() => retry()}>Try again</Button>}
      />
    </div>
  );
}
