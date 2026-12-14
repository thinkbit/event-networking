import { PageSkeleton } from "@/components/page-skeleton";

/** Placeholder while the onboarding questions load. */
export default function QuestionsLoading() {
  return <PageSkeleton label="Loading onboarding questions" variant="form" />;
}
