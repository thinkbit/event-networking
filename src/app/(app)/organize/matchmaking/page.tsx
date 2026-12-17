import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Eye } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ErrorBlock } from "@/components/error-block";
import { EventPicker } from "@/components/event-picker";
import { PinManager } from "@/components/matchmaking/pin-manager";
import { WeightsForm } from "@/components/matchmaking/weights-form";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { Button } from "@/components/ui/button";
import { requireOrganizer } from "@/lib/auth/session";
import { getManagedEventContext } from "@/lib/interests/context";
import { loadMatchmakingAdmin } from "@/lib/organizer/matchmaking";

export const metadata: Metadata = { title: "Matchmaking" };

export default async function MatchmakingPage({ searchParams }: PageProps<"/organize/matchmaking">) {
  const user = await requireOrganizer();
  const { event } = await searchParams;
  const { events, eventId } = await getManagedEventContext(user.id, typeof event === "string" ? event : null);

  if (!eventId) {
    return (
      <Page>
        <PageHeader title="Matchmaking" />
        <EmptyState
          icon={CalendarDays}
          title="No events yet"
          description="Create an event first, then tune how people are recommended to each other."
          action={
            <Button asChild variant="outline">
              <Link href="/organize/events">Go to events</Link>
            </Button>
          }
        />
      </Page>
    );
  }

  const current = events.find((e) => e.id === eventId);
  let data: Awaited<ReturnType<typeof loadMatchmakingAdmin>> | null = null;
  try {
    data = await loadMatchmakingAdmin({ eventId, userId: user.id });
  } catch {
    data = null;
  }

  return (
    <Page>
      <PageHeader
        title="Matchmaking"
        description={
          <>
            How people are recommended to each other in <span className="font-medium text-foreground">{current?.name}</span>.
          </>
        }
        actions={
          <>
            <EventPicker events={events} selectedId={eventId} action="/organize/matchmaking" />
            <Button asChild variant="outline">
              <Link href={`/organize/matchmaking/preview?event=${eventId}`}>
                <Eye aria-hidden="true" />
                Preview recommendations
              </Link>
            </Button>
          </>
        }
      />

      {!data ? (
        <ErrorBlock
          title="Could not load the matchmaking settings"
          description="Something went wrong while loading this event's settings. Refresh the page to try again."
        />
      ) : (
        <>
          <Section
            title="Weights"
            description="How much each factor counts in a person's score. Attendees see the list ranked this way from their next visit."
          >
            {/* key: a saved change or another event starts the form from the stored values. */}
            <WeightsForm
              key={`${eventId}-${data.weights.sharedInterest}-${data.weights.offerMeetsSeek}-${data.weights.groupPair}`}
              eventId={eventId}
              weights={data.weights}
              canEdit={data.canEdit}
            />
          </Section>

          <Section
            title="Featured people"
            description="Pin a person to a group, for example a sponsor to your buyers. They appear first in each member's recommendations with a Featured label, unless that member already saved or skipped them, blocked them or cannot meet their group."
          >
            <PinManager
              eventId={eventId}
              pins={data.pins}
              groups={data.groups}
              people={data.people}
              peopleTruncated={data.peopleTruncated}
              canEdit={data.canEdit}
            />
          </Section>
        </>
      )}
    </Page>
  );
}
