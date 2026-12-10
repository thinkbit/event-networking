import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Copy } from "lucide-react";

import { EventForm } from "@/components/events/event-form";
import { EventStatusControl } from "@/components/events/event-status-control";
import { JoinCodeCard } from "@/components/invites/join-code-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/organize/events">
          <ArrowLeft aria-hidden="true" />
          All events
        </Link>
      </Button>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">{event.name}</h1>
          <Badge variant={event.status === "open" ? "default" : "outline"}>{EVENT_STATUS_LABEL[event.status]}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          {orgName} · {formatEventDayRange(event.startsOn, event.endsOn)} · {event.timeZone}
          {event.venue ? ` · ${event.venue}` : ""}
        </p>
        <p className="text-xs text-muted-foreground">
          Created {formatEventDateTime(event.createdAt, event.timeZone)} ({event.timeZone.replaceAll("_", " ")} time)
        </p>
        {created === "1" && (
          <p role="status" className="text-sm text-muted-foreground">
            Event created as a draft.
          </p>
        )}
        {duplicated === "1" && (
          <p role="status" className="text-sm text-muted-foreground">
            Event duplicated as a draft with a new join code. Tags, groups, rules, locations and meeting windows were copied; nobody is
            invited yet.
            {skippedWindows > 0 &&
              ` ${skippedWindows} meeting ${skippedWindows === 1 ? "window was" : "windows were"} outside the new dates and not copied.`}
          </p>
        )}
        {canEdit && (
          <Button asChild variant="outline" size="sm">
            <Link href={`/organize/events/${event.id}/duplicate`}>
              <Copy aria-hidden="true" />
              Duplicate event
            </Link>
          </Button>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Card className="order-2 lg:order-1 lg:row-span-2">
          <CardHeader>
            <CardTitle className="text-lg">
              <h2>Details</h2>
            </CardTitle>
            {!canEdit && (
              <CardDescription>
                You are {ORG_ROLE_LABEL[role].toLowerCase()} of {orgName}. Only owners and admins edit events.
              </CardDescription>
            )}
          </CardHeader>
          <CardContent>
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
          </CardContent>
        </Card>

        <Card className="order-1 h-fit lg:order-2">
          <CardHeader>
            <CardTitle className="text-lg">
              <h2>Status: {EVENT_STATUS_LABEL[event.status]}</h2>
            </CardTitle>
            <CardDescription>Events go from draft to open to closed.</CardDescription>
          </CardHeader>
          <CardContent>
            {canEdit ? (
              <EventStatusControl eventId={event.id} eventName={event.name} status={event.status} />
            ) : (
              <p className="text-sm text-muted-foreground">Only owners and admins change the status.</p>
            )}
          </CardContent>
        </Card>

        <Card className="order-3 h-fit lg:col-start-2">
          <CardHeader>
            <CardTitle className="text-lg">
              <h2>Join code</h2>
            </CardTitle>
            <CardDescription>
              <Link href={`/organize/attendees?event=${event.id}`} className="underline underline-offset-4 hover:text-foreground">
                Manage invites
              </Link>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <JoinCodeCard
              eventId={event.id}
              eventName={event.name}
              joinCode={event.joinCode}
              joinMode={event.joinMode}
              status={event.status}
              canRegenerate={canEdit}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
