import { Skeleton } from "@/components/ui/skeleton";

/** Fallback while any signed-in page loads. Pages with their own loading.tsx override it. */
export default function AppLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-4 w-72" />
      <Skeleton className="h-48 w-full rounded-xl" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}
