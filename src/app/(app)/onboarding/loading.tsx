import { PageSkeleton } from "@/components/page-skeleton";

/** Loading state of /onboarding: a form skeleton, never a blank page. */
export default function OnboardingLoading() {
  return <PageSkeleton label="Loading questions" variant="form" />;
}
