"use client";

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";

/** Error state of the matchmaking settings and the preview. */
export default function MatchmakingError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert">
      <EmptyState
        icon={TriangleAlert}
        title="We could not load matchmaking"
        description="Check your connection and try again. Nothing was changed."
        headingLevel="h1"
        action={<Button onClick={() => retry()} className="h-11 sm:h-9">Try again</Button>}
      />
    </div>
  );
}
