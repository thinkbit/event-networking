import { PageSkeleton } from "@/components/page-skeleton";

/** Loading state of /recommendations and /recommendations/saved: skeleton cards, never a blank page. */
export default function RecommendationsLoading() {
  return <PageSkeleton label="Loading recommendations" variant="cards" />;
}
