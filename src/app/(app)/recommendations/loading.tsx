import { PageSkeleton } from "@/components/page-skeleton";

/** Loading state of /recommendations and /recommendations/saved. */
export default function RecommendationsLoading() {
  return <PageSkeleton label="Loading recommendations" variant="cards" />;
}
