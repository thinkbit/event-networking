import { Skeleton } from "@/components/ui/skeleton";

/** Shown while the meetings table loads. */
export default function MeetingsLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading meetings">
      <div className="space-y-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-80" />
      </div>
      <Skeleton className="h-28 w-full rounded-xl" />
      <div className="space-y-2">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-14 w-full rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-40 w-full rounded-xl" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}
