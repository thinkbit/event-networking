import type { Metadata } from "next";
import { CalendarDays, MapPin } from "lucide-react";

import { switchEvent } from "@/app/(app)/event-actions";
import { EmptyState } from "@/components/empty-state";
import { JoinEventForm } from "@/components/profile/join-event-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getActiveAttendance } from "@/lib/attendee/attendance";
import { formatEventDates } from "@/lib/format";

export const metadata: Metadata = { title: "My events" };

const STATUS_LABEL = { draft: "Draft", open: "Open", closed: "Closed" } as const;

export default async function MyEventsPage() {
  const { active, all } = await getActiveAttendance();

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">My events</h1>
        <p className="text-sm text-muted-foreground">
          Join an event with its join code or invite, and pick the event you are networking at.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <section aria-labelledby="joined-heading" className="space-y-3">
          <h2 id="joined-heading" className="text-lg font-semibold">
            Events you joined
          </h2>
          {all.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="You have not joined an event yet"
              description="Enter the join code from your invite, or open the invite link you received."
              className="max-w-none"
            />
          ) : (
            <ul className="space-y-3">
              {all.map(({ event, attendeeId }) => {
                const isCurrent = active?.event.id === event.id;
                return (
                  <li key={attendeeId}>
                    <Card className={isCurrent ? "border-brand" : undefined}>
                      <CardHeader>
                        <div className="flex flex-wrap items-center gap-2">
                          <CardTitle className="text-base">
                            <h3>{event.name}</h3>
                          </CardTitle>
                          {isCurrent && <Badge>Current event</Badge>}
                          <Badge variant="outline">{STATUS_LABEL[event.status]}</Badge>
                        </div>
                        <CardDescription className="flex flex-wrap gap-x-4 gap-y-1">
                          <span className="inline-flex items-center gap-1.5">
                            <CalendarDays aria-hidden="true" className="size-3.5" />
                            {formatEventDates(event.startsOn, event.endsOn)}
                          </span>
                          {event.venue && (
                            <span className="inline-flex items-center gap-1.5">
                              <MapPin aria-hidden="true" className="size-3.5" />
                              {event.venue}
                            </span>
                          )}
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <form action={switchEvent}>
                          <input type="hidden" name="eventId" value={event.id} />
                          <Button type="submit" variant={isCurrent ? "default" : "outline"}>
                            {isCurrent ? "Open my profile" : "Switch to this event"}
                            <span className="sr-only"> for {event.name}</span>
                          </Button>
                        </form>
                      </CardContent>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-labelledby="join-heading">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">
                <h2 id="join-heading">Join an event</h2>
              </CardTitle>
              <CardDescription>Use the join code from your invite.</CardDescription>
            </CardHeader>
            <CardContent>
              <JoinEventForm />
            </CardContent>
          </Card>
        </section>
      </div>
    </div>
  );
}
