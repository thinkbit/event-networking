import Link from "next/link";

import { Button } from "@/components/ui/button";
import { LEADS_PAGE_SIZE } from "@/lib/domain/leads";
import { formatCount } from "@/lib/domain/numbers";

type LeadsPaginationProps = {
  page: number;
  total: number;
  /** Link to a page of the same report. */
  hrefFor: (page: number) => string;
};

/** "Showing 26–50 of 61 leads" with Previous / Next links. */
export function LeadsPagination({ page, total, hrefFor }: LeadsPaginationProps) {
  const pages = Math.max(1, Math.ceil(total / LEADS_PAGE_SIZE));
  const first = (page - 1) * LEADS_PAGE_SIZE + 1;
  const last = Math.min(page * LEADS_PAGE_SIZE, total);
  return (
    <nav aria-label="Lead pages" className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Showing {formatCount(first)}–{formatCount(last)} of {formatCount(total)} {total === 1 ? "lead" : "leads"}
      </p>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          {page > 1 ? (
            <Button asChild variant="outline" size="sm">
              <Link href={hrefFor(page - 1)} rel="prev">Previous</Link>
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled>Previous</Button>
          )}
          <span className="text-sm tabular-nums">
            Page {formatCount(page)} of {formatCount(pages)}
          </span>
          {page < pages ? (
            <Button asChild variant="outline" size="sm">
              <Link href={hrefFor(page + 1)} rel="next">Next</Link>
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled>Next</Button>
          )}
        </div>
      )}
    </nav>
  );
}
