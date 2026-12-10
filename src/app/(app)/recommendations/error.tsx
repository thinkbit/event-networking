"use client";

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";

/** Error state of /recommendations and /recommendations/saved (for example the database is unreachable). */
export default function RecommendationsError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert">
      <EmptyState
        icon={TriangleAlert}
        title="We could not load your recommendations"
        description="Check your connection and try again. Your saved and skipped people are not lost."
        headingLevel="h1"
        action={<Button onClick={() => retry()}>Try again</Button>}
      />
    </div>
  );
}
