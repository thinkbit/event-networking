import Link from "next/link";

import {
  REQUEST_STATUS_LABELS,
  REQUEST_STATUSES,
  requestsHref,
  type RequestView,
  statusCounts,
} from "@/lib/domain/meeting-requests";
import type { MeetingRequestStatus } from "@/lib/supabase/types";
import { cn } from "@/lib/utils";

/** Status filter chips for the Inbox and Sent lists: All, Pending, Accepted, Declined, Cancelled, Expired. */
export function StatusFilter({ active, requests }: { active: MeetingRequestStatus | null; requests: Pick<RequestView, "status">[] }) {
  const counts = statusCounts(requests);
  const items = [
    { key: "all", status: null, label: "All", count: requests.length },
    ...REQUEST_STATUSES.map((status) => ({ key: status, status, label: REQUEST_STATUS_LABELS[status], count: counts[status] })),
  ];

  return (
    <nav aria-label="Filter requests by status">
      <ul className="flex flex-wrap gap-2">
        {items.map((item) => {
          const selected = item.status === active;
          return (
            <li key={item.key}>
              <Link
                href={requestsHref(item.status)}
                aria-current={selected ? "page" : undefined}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors hover:bg-accent",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                  selected && "border-primary bg-primary text-primary-foreground hover:bg-primary",
                )}
              >
                {item.label}
                <span className={cn("text-xs tabular-nums", selected ? "text-primary-foreground/80" : "text-muted-foreground")}>
                  {item.count}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
