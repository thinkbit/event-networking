import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { CalendarDays, CircleCheck, Flag, ShieldCheck, TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ReviewForm } from "@/components/reports/review-form";
import { ScheduleEventPicker } from "@/components/schedule/event-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ACTIVE_EVENT_COOKIE, pickActiveEventId } from "@/lib/active-event";
import {
  REPORT_REASON_LABELS,
  REPORT_STATUSES,
  REPORT_STATUS_LABELS,
  parseStatusFilter,
  type ReportStatus,
} from "@/lib/domain/reports";
import { getMyOrgs, loadOrganizerEvent, loadOrganizerEvents } from "@/lib/organizer/events";
import { loadReports, type ReportListItem, type ReportParty } from "@/lib/organizer/reports";

export const metadata: Metadata = { title: "Reports" };

const FILTERS = [...REPORT_STATUSES, "all"] as const;
const FILTER_LABEL: Record<(typeof FILTERS)[number], string> = { ...REPORT_STATUS_LABELS, all: "All" };

const RESULT_NOTICE: Record<string, string> = {
  dismissed: "Report dismissed.",
  actioned: "Report marked actioned.",
  removed: "Report marked actioned and the attendee was removed from the event.",
};

const STATUS_BADGE: Record<ReportStatus, "default" | "secondary" | "outline"> = {
  open: "default",
  dismissed: "secondary",
  actioned: "outline",
};

/** Organizer review queue: open reports of the selected event, newest first, with Dismiss / Mark actioned. */
export default async function ReportsPage({ searchParams }: PageProps<"/organize/reports">) {
  const params = await searchParams;
  const orgs = await getMyOrgs();
  const events = await loadOrganizerEvents(orgs.map((o) => o.orgId));
  const requested = typeof params.event === "string" ? params.event : null;
  const cookieStore = await cookies();
  const eventId =
    requested && events.some((e) => e.id === requested)
      ? requested
      : pickActiveEventId(cookieStore.get(ACTIVE_EVENT_COOKIE)?.value, events);
  const found = eventId ? await loadOrganizerEvent(eventId) : null;

  if (!found) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
        <EmptyState
          icon={CalendarDays}
          title="No events yet"
          description="Reports come from attendees of an event. Create an event first."
          action={
            <Button asChild variant="outline">
              <Link href="/organize/events">Go to events</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const { event } = found;
  const filter = parseStatusFilter(typeof params.status === "string" ? params.status : null);
  const notice = typeof params.result === "string" ? RESULT_NOTICE[params.result] : undefined;

  let data: Awaited<ReturnType<typeof loadReports>> | null = null;
  try {
    data = await loadReports(event.id, filter);
  } catch {
    data = null;
  }

  const hrefFor = (next: (typeof FILTERS)[number]) => {
    const sp = new URLSearchParams({ event: event.id });
    if (next !== "open") sp.set("status", next);
    return `/organize/reports?${sp.toString()}`;
  };

  const when = new Intl.DateTimeFormat("en-PH", { timeZone: event.timeZone, dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
          <p className="text-sm text-muted-foreground">
            Profiles attendees of <span className="font-medium text-foreground">{event.name}</span> reported. The
            reported person is never told.
          </p>
        </div>
        <ScheduleEventPicker events={events} selectedId={event.id} action="/organize/reports" />
      </div>

      {notice && (
        <p role="status" className="flex items-center gap-2 rounded-md border border-brand/30 bg-accent px-3 py-2 text-sm">
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-brand" />
          {notice}
        </p>
      )}

      <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
        {FILTERS.map((s) => (
          <Button key={s} asChild size="sm" variant={s === filter ? "default" : "outline"}>
            <Link href={hrefFor(s)} aria-current={s === filter ? "page" : undefined}>
              {FILTER_LABEL[s]}
              {data && <span className="tabular-nums opacity-80">({data.counts[s]})</span>}
            </Link>
          </Button>
        ))}
      </nav>

      {!data ? (
        <EmptyState
          icon={TriangleAlert}
          title="Could not load the reports"
          description="Something went wrong while loading this event's reports. Refresh the page to try again."
          className="max-w-none"
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={filter === "open" ? ShieldCheck : Flag}
          title={filter === "open" ? "No open reports" : "No reports here"}
          description={
            filter === "open"
              ? data.counts.all === 0
                ? "Nobody has reported a profile in this event. Reports show up here when attendees send them."
                : "Every report has been reviewed. Check the Dismissed and Actioned tabs for past ones."
              : `No ${filter === "all" ? "" : `${FILTER_LABEL[filter].toLowerCase()} `}reports in this event.`
          }
          className="max-w-none"
          action={
            filter !== "open" ? (
              <Button asChild variant="outline">
                <Link href={hrefFor("open")}>Show open reports</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul aria-label="Reports" className="space-y-4">
          {data.items.map((report) => (
            <ReportCard key={report.id} report={report} eventId={event.id} filter={filter} when={when} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Person({ label, person }: { label: string; person: ReportParty }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">
        <span className="font-medium">{person.name}</span>
        {person.status === "removed" && <span className="text-muted-foreground"> (removed)</span>}
        {(person.jobTitle || person.company) && (
          <span className="block truncate text-xs text-muted-foreground">
            {[person.jobTitle, person.company].filter(Boolean).join(" · ")}
          </span>
        )}
      </dd>
    </div>
  );
}

function ReportCard({
  report,
  eventId,
  filter,
  when,
}: {
  report: ReportListItem;
  eventId: string;
  filter: string;
  when: Intl.DateTimeFormat;
}) {
  const reason = REPORT_REASON_LABELS[report.reason].label;
  return (
    <li>
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            <h2>
              {reason}: {report.reported.name}
            </h2>
            <Badge variant={STATUS_BADGE[report.status]}>{REPORT_STATUS_LABELS[report.status]}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid gap-3 sm:grid-cols-2">
            <Person label="Reported person" person={report.reported} />
            <Person label="Reported by" person={report.reporter} />
          </dl>
          <p className="text-xs text-muted-foreground">Sent {when.format(new Date(report.createdAt))}</p>

          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Reporter&apos;s note</p>
            {report.details ? (
              <p className="text-sm whitespace-pre-line">{report.details}</p>
            ) : (
              <p className="text-sm text-muted-foreground">No note.</p>
            )}
          </div>

          {report.status === "open" ? (
            <ReviewForm
              reportId={report.id}
              eventId={eventId}
              filter={filter}
              reportedName={report.reported.name}
              alreadyRemoved={report.reported.status === "removed"}
            />
          ) : (
            <div className="space-y-1 border-t pt-4">
              <p className="text-xs text-muted-foreground">
                {REPORT_STATUS_LABELS[report.status]}
                {report.reviewedAt ? ` ${when.format(new Date(report.reviewedAt))}` : ""}
              </p>
              {report.organizerNote ? (
                <p className="text-sm whitespace-pre-line">{report.organizerNote}</p>
              ) : (
                <p className="text-sm text-muted-foreground">No organizer note.</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </li>
  );
}
