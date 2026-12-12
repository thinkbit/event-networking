import Link from "next/link";
import { ArrowRightLeft, CalendarClock, MapPin } from "lucide-react";

import { AnswerButtons } from "@/components/requests/answer-buttons";
import { CancelRequestButton } from "@/components/requests/cancel-request-button";
import { Badge } from "@/components/ui/badge";
import {
  canAnswer,
  canWithdraw,
  REQUEST_STATUS_LABELS,
  requestTimeLabel,
  type RequestView,
} from "@/lib/domain/meeting-requests";

const STATUS_VARIANT = {
  pending: "default",
  accepted: "secondary",
  declined: "outline",
  cancelled: "outline",
  expired: "outline",
} as const;

/**
 * One list of requests (Inbox or Sent). Pending ones you received carry Accept and Decline; pending
 * ones you sent can be cancelled. Each card leads with the person and the time (event time zone,
 * 12-hour clock); the status is a word, not only a colour.
 */
export function RequestList({ label, requests, timeZone }: { label: string; requests: RequestView[]; timeZone: string }) {
  return (
    <ul aria-label={label} className="space-y-3">
      {requests.map((request) => (
        <li key={request.id} className="space-y-3 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <p className="truncate font-medium">
                <Link
                  href={`/directory/${request.otherId}`}
                  className="rounded-sm underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {request.otherName}
                </Link>
              </p>
              <p className="flex items-center gap-1.5 text-sm font-medium tabular-nums">
                <CalendarClock aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <time dateTime={request.startsAt}>{requestTimeLabel(request, timeZone)}</time>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {request.reschedulesMeetingId && (
                <Badge variant="outline">
                  <ArrowRightLeft aria-hidden="true" />
                  New time
                </Badge>
              )}
              <Badge variant={STATUS_VARIANT[request.status]}>{REQUEST_STATUS_LABELS[request.status]}</Badge>
            </div>
          </div>

          {request.reschedulesMeetingId && request.currentStartsAt && request.currentEndsAt && (
            <p className="text-sm text-muted-foreground">
              Asks to move your meeting from{" "}
              {requestTimeLabel({ startsAt: request.currentStartsAt, endsAt: request.currentEndsAt }, timeZone)}.
            </p>
          )}

          {request.message && <p className="whitespace-pre-wrap break-words text-sm">{request.message}</p>}

          {request.status === "accepted" && request.locationName && (
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <MapPin aria-hidden="true" className="size-4 shrink-0 text-brand" />
              Meeting at {request.locationName}
            </p>
          )}
          {request.status === "accepted" && request.meetingMoved && (
            <p className="text-sm text-muted-foreground">
              This meeting was moved to another time. See{" "}
              <Link href="/agenda" className="font-medium text-foreground underline underline-offset-4">
                My agenda
              </Link>
              .
            </p>
          )}
          {request.status === "cancelled" && request.meetingStatus === "cancelled" && (
            <p className="text-sm text-muted-foreground">The meeting was cancelled.</p>
          )}
          {request.status === "expired" && request.meetingStatus === null && (
            <p className="text-sm text-muted-foreground">This time has passed or was taken, so the request can no longer be answered.</p>
          )}

          {canAnswer(request) && <AnswerButtons requestId={request.id} name={request.otherName} />}
          {canWithdraw(request) && <CancelRequestButton requestId={request.id} name={request.otherName} />}
        </li>
      ))}
    </ul>
  );
}
