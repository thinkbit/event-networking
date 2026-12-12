import type { Metadata } from "next";
import { CalendarDays, MapPin } from "lucide-react";

import { switchEvent } from "@/app/(app)/event-actions";
import { EmptyState } from "@/components/empty-state";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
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
    <Page>
      <PageHeader
        title="My events"
        description="Join an event with its join code or invite, and pick the event you are networking at."
      />

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Section variant="plain" id="joined-heading" title="Events you joined">
          {all.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="You have not joined an event yet"
              description="Enter the join code from your invite, or open the invite link you received."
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
        </Section>

        <Section id="join-heading" title="Join an event" description="Use the join code from your invite." className="h-fit">
          <JoinEventForm />
        </Section>
      </div>
    </Page>
  );
}
