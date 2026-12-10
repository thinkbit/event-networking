import { Skeleton } from "@/components/ui/skeleton";

/** Loading state of /recommendations and /recommendations/saved. */
export default function RecommendationsLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading recommendations">
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-48" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-40 w-full rounded-xl" />
        ))}
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
