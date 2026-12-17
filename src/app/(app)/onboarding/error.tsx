"use client";

import { RouteError } from "@/components/error-state";

/** Error state of /onboarding (for example the database is unreachable). */
export default function OnboardingError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="We could not load the questions"
      description="Check your connection and try again. Answers you saved before are not lost."
    />
  );
}
