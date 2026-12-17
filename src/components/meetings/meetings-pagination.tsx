import { Pagination } from "@/components/pagination";
import { MEETINGS_PAGE_SIZE, meetingsHref, pageCount, type MeetingFilters } from "@/lib/domain/meetings";
import { formatCount } from "@/lib/domain/numbers";

type MeetingsPaginationProps = { eventId: string; filters: MeetingFilters; total: number };

/** "Showing 26–50 of 61 meetings" with Previous / Next links that keep the filters. */
export function MeetingsPagination({ eventId, filters, total }: MeetingsPaginationProps) {
  const first = (filters.page - 1) * MEETINGS_PAGE_SIZE + 1;
  const last = Math.min(filters.page * MEETINGS_PAGE_SIZE, total);
  return (
    <Pagination
      label="Meetings pages"
      page={filters.page}
      pageCount={pageCount(total)}
      hrefFor={(page) => meetingsHref(eventId, { ...filters, page })}
      summary={`Showing ${formatCount(first)}–${formatCount(last)} of ${formatCount(total)} ${total === 1 ? "meeting" : "meetings"}`}
    />
  );
}
