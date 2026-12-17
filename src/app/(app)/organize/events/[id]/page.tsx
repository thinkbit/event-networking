import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Copy } from "lucide-react";

import { EventForm } from "@/components/events/event-form";
import { EventStatusControl } from "@/components/events/event-status-control";
import { JoinCodeCard } from "@/components/invites/join-code-card";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { parseSkippedParam } from "@/lib/domain/event-duplicate";
import { EVENT_STATUS_LABEL, ORG_ROLE_LABEL, canEditEvents, timeZoneOptions } from "@/lib/domain/events";
import { formatEventDateTime, formatEventDayRange } from "@/lib/format";
import { loadOrganizerEvent } from "@/lib/organizer/events";

export const metadata: Metadata = { title: "Event" };

export default async function OrganizerEventPage({ params, searchParams }: PageProps<"/organize/events/[id]">) {
  const { id } = await params;
  const { created, duplicated, skipped } = await searchParams;
  const skippedWindows = parseSkippedParam(skipped);
  // Unknown ids and events of other organizations look the same: not found.
  const found = await loadOrganizerEvent(id);
  if (!found) notFound();
  const { event, role, orgName } = found;
  const canEdit = canEditEvents(role);

  const zones = timeZoneOptions();
  const timeZones = zones.includes(event.timeZone) ? zones : [event.timeZone, ...zones];

  return (
    <Page>
      <PageHeader
        breadcrumbs={[{ label: "Events", href: "/organize/events" }, { label: event.name }]}
        title={event.name}
        badges={<Badge variant={event.status === "open" ? "default" : "outline"}>{EVENT_STATUS_LABEL[event.status]}</Badge>}
        description={`${orgName} · ${formatEventDayRange(event.startsOn, event.endsOn)} · ${event.timeZone}${event.venue ? ` · ${event.venue}` : ""}`}
        actions={
          canEdit ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`/organize/events/${event.id}/duplicate`}>
                <Copy aria-hidden="true" />
                Duplicate event
              </Link>
            </Button>
          ) : undefined
        }
      />
      <p className="-mt-4 text-xs text-muted-foreground">
        Created {formatEventDateTime(event.createdAt, event.timeZone)} ({event.timeZone.replaceAll("_", " ")} time)
      </p>
      {created === "1" && <Notice variant="success">Event created as a draft.</Notice>}
      {duplicated === "1" && (
        <Notice variant="success">
          Event duplicated as a draft with a new join code. Tags, groups, rules, locations and meeting windows were copied; nobody is
          invited yet.
          {skippedWindows > 0 &&
            ` ${skippedWindows} meeting ${skippedWindows === 1 ? "window was" : "windows were"} outside the new dates and not copied.`}
        </Notice>
      )}

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Section
          title="Details"
          description={
            canEdit ? undefined : `You are ${ORG_ROLE_LABEL[role].toLowerCase()} of ${orgName}. Only owners and admins edit events.`
          }
          className="order-2 lg:order-1 lg:row-span-2"
        >
          {canEdit ? (
            <EventForm
              mode="edit"
              eventId={event.id}
              timeZones={timeZones}
              initial={{
                name: event.name,
                startsOn: event.startsOn,
                endsOn: event.endsOn,
                timeZone: event.timeZone,
                venue: event.venue ?? "",
                description: event.description ?? "",
              }}
            />
          ) : (
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Dates</dt>
                <dd>{formatEventDayRange(event.startsOn, event.endsOn)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Time zone</dt>
                <dd>{event.timeZone}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">Venue</dt>
                <dd>{event.venue ?? "Not set"}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">Description</dt>
                <dd className="whitespace-pre-line">{event.description ?? "No description yet."}</dd>
              </div>
            </dl>
          )}
        </Section>

        <Section
          title={`Status: ${EVENT_STATUS_LABEL[event.status]}`}
          description="Events go from draft to open to closed."
          className="order-1 h-fit lg:order-2"
        >
          {canEdit ? (
            <EventStatusControl eventId={event.id} eventName={event.name} status={event.status} />
          ) : (
            <p className="text-sm text-muted-foreground">Only owners and admins change the status.</p>
          )}
        </Section>

        <Section
          title="Join code"
          description={
            <Link href={`/organize/attendees?event=${event.id}`} className="underline underline-offset-4 hover:text-foreground">
              Manage invites
            </Link>
          }
          className="order-3 h-fit lg:col-start-2"
        >
          <JoinCodeCard
            eventId={event.id}
            eventName={event.name}
            joinCode={event.joinCode}
            joinMode={event.joinMode}
            status={event.status}
            canRegenerate={canEdit}
          />
        </Section>
      </div>
    </Page>
  );
}
