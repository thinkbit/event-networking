import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldAlert } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { EventForm } from "@/components/events/event-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DEFAULT_TIME_ZONE } from "@/config/app";
import { canEditEvents, timeZoneOptions } from "@/lib/domain/events";
import { getMyOrgs } from "@/lib/organizer/events";

export const metadata: Metadata = { title: "New event" };

export default async function NewEventPage() {
  const orgs = (await getMyOrgs()).filter((o) => canEditEvents(o.role));

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/organize/events">
          <ArrowLeft aria-hidden="true" />
          All events
        </Link>
      </Button>

      {orgs.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          headingLevel="h1"
          title="Only owners and admins create events"
          description="Ask an owner or admin of your organization to create the event or to change your role."
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">
              <h1>New event</h1>
            </CardTitle>
            <CardDescription>The event starts as a draft. Open it when you are ready for attendees to join.</CardDescription>
          </CardHeader>
          <CardContent>
            <EventForm
              mode="create"
              orgs={orgs.map(({ orgId, orgName }) => ({ orgId, orgName }))}
              timeZones={timeZoneOptions()}
              initial={{ name: "", startsOn: "", endsOn: "", timeZone: DEFAULT_TIME_ZONE, venue: "", description: "" }}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
