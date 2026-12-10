"use client";

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { ACTIONS } from "@/config/copy";

type RouteErrorProps = {
  error: unknown;
  retry: () => void;
  title?: string;
  description?: string;
};

/**
 * Body of every `error.tsx`: a page that failed to load, with a "Try again" button. Each route's
 * error.tsx only sets its own wording; the layout, the alert role and the logging live here.
 */
export function RouteError({
  error,
  retry,
  title = "Something went wrong",
  description = "We could not load this page. Check your connection and try again.",
}: RouteErrorProps) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert">
      <EmptyState
        icon={TriangleAlert}
        title={title}
        description={description}
        headingLevel="h1"
        action={<Button onClick={() => retry()}>{ACTIONS.tryAgain}</Button>}
      />
    </div>
  );
}
