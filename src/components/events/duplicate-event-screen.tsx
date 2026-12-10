import Link from "next/link";
import { ArrowLeft, Check, X } from "lucide-react";

import { DuplicateEventForm } from "@/components/events/duplicate-event-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LEFT_OUT_ITEMS, copiedItems, copyName, type DuplicateCounts } from "@/lib/domain/event-duplicate";
import { formatEventDayRange } from "@/lib/format";

export type DuplicateEventScreenProps = {
  event: { id: string; name: string; startsOn: string; endsOn: string; timeZone: string };
  orgName: string;
  /** False for staff: they see why instead of the form (the action refuses them anyway). */
  canDuplicate: boolean;
  counts: DuplicateCounts;
  windowDays: string[];
};

/** NET-01-5: the "Duplicate event" screen body. Data comes from the page; no fetching here. */
export function DuplicateEventScreen({ event, orgName, canDuplicate, counts, windowDays }: DuplicateEventScreenProps) {
  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href={`/organize/events/${event.id}`}>
          <ArrowLeft aria-hidden="true" />
          Back to {event.name}
        </Link>
      </Button>

      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Duplicate event</h1>
        <p className="text-sm text-muted-foreground">
          Start a new draft event in {orgName} from <span className="font-medium text-foreground">{event.name}</span> (
          {formatEventDayRange(event.startsOn, event.endsOn)}, {event.timeZone.replaceAll("_", " ")}).
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-lg">
              <h2>New event</h2>
            </CardTitle>
            <CardDescription>The copy starts as a draft with its own join code. Nothing is sent to anyone.</CardDescription>
          </CardHeader>
          <CardContent>
            {canDuplicate ? (
              <DuplicateEventForm
                eventId={event.id}
                defaultName={copyName(event.name)}
                source={{ startsOn: event.startsOn, endsOn: event.endsOn }}
                windowDays={windowDays}
              />
            ) : (
              <p className="text-sm text-muted-foreground">Only owners and admins of {orgName} can duplicate events.</p>
            )}
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-lg">
              <h2>What is copied</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5 text-sm">
            <ul className="space-y-2">
              {copiedItems(counts).map((item) => (
                <li key={item} className="flex gap-2">
                  <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <div className="space-y-2">
              <h3 className="font-medium">Not copied</h3>
              <ul className="space-y-2">
                {LEFT_OUT_ITEMS.map((item) => (
                  <li key={item} className="flex gap-2 text-muted-foreground">
                    <X aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
