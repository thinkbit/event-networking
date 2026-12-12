import { Skeleton } from "@/components/ui/skeleton";

/** Loading state of /contacts, /contacts/badge and /contacts/add. */
export default function ContactsLoading() {
  return (
    <div className="mx-auto max-w-3xl space-y-6" role="status" aria-label="Loading contacts">
      <div className="space-y-2">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-4 w-56" />
      </div>
      <div className="space-y-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-36 w-full rounded-xl" />
        ))}
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
