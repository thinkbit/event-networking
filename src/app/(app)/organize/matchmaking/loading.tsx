import { Skeleton } from "@/components/ui/skeleton";

/** Loading state of the matchmaking settings and the preview: the title and two cards. */
export default function MatchmakingLoading() {
  return (
    <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading matchmaking">
      <div className="space-y-2">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <Skeleton className="h-44 w-full rounded-xl" />
      <Skeleton className="h-44 w-full rounded-xl" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}
