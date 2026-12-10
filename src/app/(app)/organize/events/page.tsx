import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Globe, MapPin, Plus, UsersRound } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EVENT_STATUS_LABEL, canEditEvents } from "@/lib/domain/events";
import { formatEventDayRange } from "@/lib/format";
import { getMyOrgs, loadOrganizerEvents } from "@/lib/organizer/events";

export const metadata: Metadata = { title: "Events" };

export default async function OrganizerEventsPage() {
  const orgs = await getMyOrgs();
  const events = await loadOrganizerEvents(orgs.map((o) => o.orgId));
  const canCreate = orgs.some((o) => canEditEvents(o.role));
  const orgName = new Map(orgs.map((o) => [o.orgId, o.orgName]));
  const showOrg = orgs.length > 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Events</h1>
          <p className="text-sm text-muted-foreground">
            Events of {showOrg ? "your organizations" : (orgs[0]?.orgName ?? "your organization")}. New events start as drafts.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/organize/events/organizers">
              <UsersRound aria-hidden="true" />
              Organizers
            </Link>
          </Button>
          {canCreate && (
            <Button asChild>
              <Link href="/organize/events/new">
                <Plus aria-hidden="true" />
                New event
              </Link>
            </Button>
          )}
        </div>
      </div>

      {events.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No events yet"
          description={
            canCreate
              ? "Create your first event. It stays a draft until you open it."
              : "When an owner or admin creates an event, it shows here."
          }
          className="max-w-none"
          action={
            canCreate ? (
              <Button asChild>
                <Link href="/organize/events/new">Create an event</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {events.map((event) => (
            <li key={event.id}>
              <Card className="relative h-full transition-colors focus-within:border-ring hover:border-ring">
                <CardHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-base">
                      <h2>
                        <Link
                          href={`/organize/events/${event.id}`}
                          className="rounded-sm outline-none after:absolute after:inset-0 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        >
                          {event.name}
                        </Link>
                      </h2>
                    </CardTitle>
                    <Badge variant={event.status === "open" ? "default" : "outline"}>{EVENT_STATUS_LABEL[event.status]}</Badge>
                  </div>
                  <CardDescription className="flex flex-wrap gap-x-4 gap-y-1">
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarDays aria-hidden="true" className="size-3.5" />
                      {formatEventDayRange(event.startsOn, event.endsOn)}
                    </span>
                    {event.venue && (
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin aria-hidden="true" className="size-3.5" />
                        {event.venue}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1.5">
                      <Globe aria-hidden="true" className="size-3.5" />
                      {event.timeZone}
                    </span>
                  </CardDescription>
                  {showOrg && <p className="text-xs text-muted-foreground">{orgName.get(event.orgId)}</p>}
                </CardHeader>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
