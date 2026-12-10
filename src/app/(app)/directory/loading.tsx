import { Skeleton } from "@/components/ui/skeleton";

export default function DirectoryLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading people">
      <div className="space-y-2">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-4 w-56" />
      </div>
      <div className="lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start lg:gap-8">
        <Skeleton className="hidden h-96 w-full rounded-xl lg:block" />
        <div className="space-y-6">
          <Skeleton className="h-28 w-full lg:hidden" />
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 min-[1700px]:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-24 w-full rounded-xl" />
            ))}
          </div>
        </div>
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
