import { Skeleton } from "@/components/ui/skeleton";

type PageSkeletonProps = {
  /** What is loading, for screen readers ("Loading meetings"). */
  label?: string;
  /** The shape of the page body: a column of rows, a grid of cards, a form card, or filters + table. */
  variant?: "default" | "cards" | "form" | "table" | "sidebar";
};

/**
 * The loading state of every route (`loading.tsx`): a title and description like PageHeader's, then a
 * body in the shape of the page. Screen readers hear the label; the pulsing shapes are decoration.
 */
export function PageSkeleton({ label = "Loading", variant = "default" }: PageSkeletonProps) {
  return (
    <div className="space-y-6" role="status" aria-label={label}>
      <div className="space-y-2">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      {variant === "cards" && (
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-xl" />
          ))}
        </div>
      )}
      {variant === "form" && <Skeleton className="h-96 w-full rounded-xl" />}
      {variant === "table" && (
        <>
          <Skeleton className="h-28 w-full rounded-xl" />
          <div className="space-y-2">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-14 w-full rounded-lg" />
            ))}
          </div>
        </>
      )}
      {variant === "sidebar" && (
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
      )}
      {variant === "default" && <Skeleton className="h-48 w-full rounded-xl" />}
      <span className="sr-only">Loading…</span>
    </div>
  );
}
