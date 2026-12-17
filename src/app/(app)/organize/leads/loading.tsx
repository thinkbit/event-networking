import { Skeleton } from "@/components/ui/skeleton";

/** Shown while the sponsor lead report loads. */
export default function SponsorLeadsLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading sponsor leads">
      <div className="space-y-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-80" />
      </div>
      <div className="space-y-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-14 w-full rounded-lg" />
        ))}
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
