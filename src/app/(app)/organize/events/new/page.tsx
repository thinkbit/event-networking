import type { Metadata } from "next";
import { ShieldAlert } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { EventForm } from "@/components/events/event-form";
import { Page, PageHeader } from "@/components/page/page";
import { Card, CardContent } from "@/components/ui/card";
import { DEFAULT_TIME_ZONE } from "@/config/app";
import { canEditEvents, timeZoneOptions } from "@/lib/domain/events";
import { getMyOrgs } from "@/lib/organizer/events";

export const metadata: Metadata = { title: "New event" };

export default async function NewEventPage() {
  const orgs = (await getMyOrgs()).filter((o) => canEditEvents(o.role));

  return (
    <Page width="form">
      <PageHeader
        breadcrumbs={[{ label: "Events", href: "/organize/events" }, { label: "New event" }]}
        title="New event"
        description={
          orgs.length === 0 ? undefined : "The event starts as a draft. Open it when you are ready for attendees to join."
        }
      />

      {orgs.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title="Only owners and admins create events"
          description="Ask an owner or admin of your organization to create the event or to change your role."
        />
      ) : (
        <Card>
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
    </Page>
  );
}
