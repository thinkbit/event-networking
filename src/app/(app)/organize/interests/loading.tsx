import { PageSkeleton } from "@/components/page-skeleton";

/** Placeholder while the event's tag categories and tags load. */
export default function InterestsLoading() {
  return <PageSkeleton label="Loading tags" variant="cards" />;
}
