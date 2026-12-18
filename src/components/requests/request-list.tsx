import Link from "next/link";
import { ArrowRightLeft, CalendarClock, CheckCircle2, Clock, MapPin, XCircle } from "lucide-react";

import { AnswerButtons } from "@/components/requests/answer-buttons";
import { CancelRequestButton } from "@/components/requests/cancel-request-button";
import { PersonAvatar } from "@/components/brand/person-avatar";
import { Badge } from "@/components/ui/badge";
import {
  canAnswer,
  canWithdraw,
  REQUEST_STATUS_LABELS,
  requestTimeLabel,
  type RequestView,
} from "@/lib/domain/meeting-requests";

/** Status tone and icon (UI.md "Brand"): green done, blue waiting, grey closed. The word is always shown. */
const STATUS_STYLE = {
  pending: { variant: "blue", icon: Clock },
  accepted: { variant: "green", icon: CheckCircle2 },
  declined: { variant: "neutral", icon: XCircle },
  cancelled: { variant: "neutral", icon: XCircle },
  expired: { variant: "neutral", icon: Clock },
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
            <div className="flex min-w-0 items-start gap-3">
            <PersonAvatar seed={request.otherId} className="size-11" />
            <div className="min-w-0 space-y-1">
              <p className="truncate font-bold">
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
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {request.reschedulesMeetingId && (
                <Badge variant="violet">
                  <ArrowRightLeft aria-hidden="true" />
                  New time
                </Badge>
              )}
              {(() => {
                const { variant, icon: StatusIcon } = STATUS_STYLE[request.status];
                return (
                  <Badge variant={variant}>
                    <StatusIcon aria-hidden="true" />
                    {REQUEST_STATUS_LABELS[request.status]}
                  </Badge>
                );
              })()}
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
