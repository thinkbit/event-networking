import { Skeleton } from "@/components/ui/skeleton";

/** One placeholder card: same shape as a recommendation (photo, name, reasons, two buttons). */
function CardSkeleton() {
  return (
    <li className="flex items-center gap-3 rounded-xl border bg-card p-4" aria-hidden="true">
      <Skeleton className="size-14 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1 space-y-2">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-3 w-full" />
        <div className="flex gap-2 pt-1">
          <Skeleton className="h-11 w-24 sm:h-9" />
          <Skeleton className="h-11 w-24 sm:h-9" />
        </div>
      </div>
    </li>
  );
}

/** Loading state of /recommendations and /recommendations/saved: the page title and skeleton cards. */
export function RecommendationsSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading recommendations">
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-48" />
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </ul>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
