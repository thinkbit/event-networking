import Link from "next/link";

import { Button } from "@/components/ui/button";
import { formatCount } from "@/lib/domain/numbers";
import { MEETINGS_PAGE_SIZE, meetingsHref, pageCount, type MeetingFilters } from "@/lib/domain/meetings";

type PaginationProps = { eventId: string; filters: MeetingFilters; total: number };

/** "Showing 26–50 of 61 meetings" with Previous / Next links that keep the filters. */
export function Pagination({ eventId, filters, total }: PaginationProps) {
  const pages = pageCount(total);
  const first = (filters.page - 1) * MEETINGS_PAGE_SIZE + 1;
  const last = Math.min(filters.page * MEETINGS_PAGE_SIZE, total);
  return (
    <nav aria-label="Meetings pages" className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Showing {formatCount(first)}–{formatCount(last)} of {formatCount(total)} {total === 1 ? "meeting" : "meetings"}
      </p>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          {filters.page > 1 ? (
            <Button asChild variant="outline" size="sm">
              <Link href={meetingsHref(eventId, { ...filters, page: filters.page - 1 })} rel="prev">
                Previous
              </Link>
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled>
              Previous
            </Button>
          )}
          <span className="text-sm tabular-nums">
            Page {formatCount(filters.page)} of {formatCount(pages)}
          </span>
          {filters.page < pages ? (
            <Button asChild variant="outline" size="sm">
              <Link href={meetingsHref(eventId, { ...filters, page: filters.page + 1 })} rel="next">
                Next
              </Link>
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled>
              Next
            </Button>
          )}
        </div>
      )}
    </nav>
  );
}
