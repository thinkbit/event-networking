import { RecommendationsSkeleton } from "@/components/recommendations/recommendations-skeleton";

/** Loading state of /recommendations and /recommendations/saved: skeleton cards, never a blank page. */
export default function RecommendationsLoading() {
  return <RecommendationsSkeleton />;
}
