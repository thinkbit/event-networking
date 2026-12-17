import Link from "next/link";

import { Button } from "@/components/ui/button";
import { ACTIONS } from "@/config/copy";
import { formatCount } from "@/lib/domain/numbers";

type PaginationProps = {
  /** Names the nav for screen readers ("Meetings pages"). */
  label: string;
  page: number;
  pageCount: number;
  /** Link of page `n`; keeps the current filters. */
  hrefFor: (page: number) => string;
  /** "Showing 26–50 of 61 meetings", on the left. */
  summary?: React.ReactNode;
};

/** Previous / Next links with "Page 2 of 5". Always the same layout; the unavailable button is disabled. */
export function Pagination({ label, page, pageCount, hrefFor, summary }: PaginationProps) {
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-3">
      {summary ? (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {summary}
        </p>
      ) : (
        <span />
      )}
      {pageCount > 1 && (
        <div className="flex items-center gap-2">
          {page > 1 ? (
            <Button asChild variant="outline" size="sm">
              <Link href={hrefFor(page - 1)} rel="prev">
                {ACTIONS.previous}
              </Link>
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled>
              {ACTIONS.previous}
            </Button>
          )}
          <span className="text-sm tabular-nums">
            Page {formatCount(page)} of {formatCount(pageCount)}
          </span>
          {page < pageCount ? (
            <Button asChild variant="outline" size="sm">
              <Link href={hrefFor(page + 1)} rel="next">
                {ACTIONS.next}
              </Link>
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled>
              {ACTIONS.next}
            </Button>
          )}
        </div>
      )}
    </nav>
  );
}
