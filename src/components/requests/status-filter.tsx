import { FilterNav } from "@/components/filter-nav";
import {
  REQUEST_STATUS_LABELS,
  REQUEST_STATUSES,
  requestsHref,
  type RequestView,
  statusCounts,
} from "@/lib/domain/meeting-requests";
import type { MeetingRequestStatus } from "@/lib/supabase/types";

/**
 * Status filter for the Inbox and Sent lists: All, Pending, Accepted, Declined, Cancelled, Expired,
 * each with its count. Uses the app's shared FilterNav (plain links, `aria-current="page"`).
 */
export function StatusFilter({ active, requests }: { active: MeetingRequestStatus | null; requests: Pick<RequestView, "status">[] }) {
  const counts = statusCounts(requests);
  const items = [
    { key: "all", href: requestsHref(null), label: "All", count: requests.length, active: active === null },
    ...REQUEST_STATUSES.map((status) => ({
      key: status,
      href: requestsHref(status),
      label: REQUEST_STATUS_LABELS[status],
      count: counts[status],
      active: status === active,
    })),
  ];

  return <FilterNav label="Filter requests by status" items={items} />;
}
