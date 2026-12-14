"use client";

import { RouteError } from "@/components/error-state";

/** Shown when the onboarding questions page fails to load. */
export default function QuestionsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="Could not load the onboarding questions"
      description="We could not load this event's questions. Check your connection and try again. Nothing was changed."
    />
  );
}
