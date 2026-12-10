import { Skeleton } from "@/components/ui/skeleton";

/** Shown while the agenda loads. */
export default function AgendaLoading() {
  return (
    <div className="mx-auto max-w-3xl space-y-6" role="status" aria-label="Loading your agenda">
      <div className="space-y-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-72" />
      </div>
      <Skeleton className="h-6 w-32" />
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-28 w-full rounded-xl" />
      ))}
      <span className="sr-only">Loading…</span>
    </div>
  );
}
