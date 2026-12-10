import Link from "next/link";
import { CalendarClock, MapPin } from "lucide-react";

import { AnswerButtons } from "@/components/requests/answer-buttons";
import { Badge } from "@/components/ui/badge";
import { canAnswer, REQUEST_STATUS_LABELS, requestTimeLabel, type RequestView } from "@/lib/domain/meeting-requests";

const STATUS_VARIANT = {
  pending: "default",
  accepted: "secondary",
  declined: "outline",
  cancelled: "outline",
  expired: "outline",
} as const;

/** One list of requests (Inbox or Sent). Pending ones you received carry Accept and Decline. */
export function RequestList({ label, requests, timeZone }: { label: string; requests: RequestView[]; timeZone: string }) {
  return (
    <ul aria-label={label} className="space-y-3">
      {requests.map((request) => (
        <li key={request.id} className="space-y-3 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-medium">
                <Link href={`/directory/${request.otherId}`} className="underline-offset-4 hover:underline">
                  {request.otherName}
                </Link>
              </p>
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <CalendarClock aria-hidden="true" className="size-4 shrink-0" />
                {requestTimeLabel(request, timeZone)}
              </p>
            </div>
            <Badge variant={STATUS_VARIANT[request.status]}>{REQUEST_STATUS_LABELS[request.status]}</Badge>
          </div>

          {request.message && <p className="whitespace-pre-wrap break-words text-sm">{request.message}</p>}

          {request.status === "accepted" && request.locationName && (
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <MapPin aria-hidden="true" className="size-4 shrink-0 text-brand" />
              Meeting at {request.locationName}
            </p>
          )}

          {canAnswer(request) && <AnswerButtons requestId={request.id} name={request.otherName} />}
        </li>
      ))}
    </ul>
  );
}
