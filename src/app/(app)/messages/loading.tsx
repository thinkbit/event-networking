import { Skeleton } from "@/components/ui/skeleton";

/** Loading state of /messages and /messages/<id>. */
export default function MessagesLoading() {
  return (
    <div className="mx-auto max-w-3xl space-y-6" role="status" aria-label="Loading messages">
      <div className="space-y-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-56" />
      </div>
      <div className="space-y-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-20 w-full rounded-xl" />
        ))}
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
