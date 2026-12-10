import { Skeleton } from "@/components/ui/skeleton";

/** Shown while the meeting requests load. */
export default function RequestsLoading() {
  return (
    <div className="mx-auto max-w-3xl space-y-6" role="status" aria-label="Loading meeting requests">
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80" />
      </div>
      <Skeleton className="h-9 w-full max-w-md rounded-full" />
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-24 w-full rounded-xl" />
      ))}
      <span className="sr-only">Loading…</span>
    </div>
  );
}
