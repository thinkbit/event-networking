import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Eye, TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { EventPicker } from "@/components/interests/event-picker";
import { PinManager } from "@/components/matchmaking/pin-manager";
import { WeightsForm } from "@/components/matchmaking/weights-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { requireOrganizer } from "@/lib/auth/session";
import { getManagedEventContext } from "@/lib/interests/context";
import { loadMatchmakingAdmin } from "@/lib/organizer/matchmaking";

export const metadata: Metadata = { title: "Matchmaking" };

export default async function Page({ searchParams }: PageProps<"/organize/matchmaking">) {
  const user = await requireOrganizer();
  const { event } = await searchParams;
  const { events, eventId } = await getManagedEventContext(user.id, typeof event === "string" ? event : null);

  if (!eventId) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Matchmaking</h1>
        <EmptyState
          icon={CalendarDays}
          title="No events yet"
          description="Create an event first, then tune how people are recommended to each other."
          action={
            <Button asChild variant="outline" className="h-11 sm:h-9">
              <Link href="/organize/events">Go to events</Link>
            </Button>
          }
        />
      </div>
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Matchmaking</h1>
          <p className="text-sm text-muted-foreground">
            How people are recommended to each other in <span className="font-medium text-foreground">{current?.name}</span>.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <EventPicker events={events} selectedId={eventId} action="/organize/matchmaking" />
          <Button asChild variant="outline" className="h-11 sm:h-9">
            <Link href={`/organize/matchmaking/preview?event=${eventId}`}>
              <Eye aria-hidden="true" />
              Preview recommendations
            </Link>
          </Button>
        </div>
      </div>

      {!data ? (
        <EmptyState
          icon={TriangleAlert}
          title="Could not load the matchmaking settings"
          description="Something went wrong while loading this event's settings. Refresh the page to try again."
        />
      ) : (
        <>
          <Card>
            <CardHeader>
              <h2 className="leading-none font-semibold">Weights</h2>
              <CardDescription>
                How much each factor counts in a person&apos;s score. Attendees see the list ranked this way from their next visit.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {/* key: a saved change or another event starts the form from the stored values. */}
              <WeightsForm
                key={`${eventId}-${data.weights.sharedInterest}-${data.weights.offerMeetsSeek}-${data.weights.groupPair}`}
                eventId={eventId}
                weights={data.weights}
                canEdit={data.canEdit}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="leading-none font-semibold">Featured people</h2>
              <CardDescription>
                Pin a person to a group, for example a sponsor to your buyers. They appear first in each member&apos;s recommendations with a
                Featured label, unless that member already saved or skipped them, blocked them or cannot meet their group.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <PinManager
                eventId={eventId}
                pins={data.pins}
                groups={data.groups}
                people={data.people}
                peopleTruncated={data.peopleTruncated}
                canEdit={data.canEdit}
              />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
