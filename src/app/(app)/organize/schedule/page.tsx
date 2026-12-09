import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ScheduleEventPicker } from "@/components/schedule/event-picker";
import { LocationManager } from "@/components/schedule/location-manager";
import { WindowManager } from "@/components/schedule/window-manager";
import { Button } from "@/components/ui/button";
import { requireOrganizer } from "@/lib/auth/session";
import { getManagedEvents, loadSchedule } from "@/lib/schedule/data";

export const metadata: Metadata = { title: "Slots & locations" };

export default async function Page({ searchParams }: PageProps<"/organize/schedule">) {
  const user = await requireOrganizer();
  const { event } = await searchParams;
  const { events, eventId } = await getManagedEvents(user.id, typeof event === "string" ? event : null);
  const current = events.find((e) => e.id === eventId);

  if (!current) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Slots & locations</h1>
        <EmptyState
          icon={CalendarDays}
          title="No events yet"
          description="Create an event first, then set its meeting windows and tables."
          action={
            <Button asChild variant="outline">
              <Link href="/organize/events">Go to events</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const { windows, locations, error } = await loadSchedule(current.id);
  const totalSlots = windows.reduce((n, w) => n + w.slots.length, 0);
  const activeLocations = locations.filter((l) => l.active).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Slots & locations</h1>
          <p className="text-sm text-muted-foreground">
            When and where meetings happen at <span className="font-medium text-foreground">{current.name}</span>. Times
            are shown in {current.timeZone}.
          </p>
        </div>
        <ScheduleEventPicker events={events} selectedId={current.id} action="/organize/schedule" />
      </div>

      {error ? (
        <EmptyState
          icon={TriangleAlert}
          title="Could not load the schedule"
          description="Something went wrong while loading this event's windows and locations. Refresh the page to try again."
        />
      ) : (
        <>
          <dl className="grid grid-cols-3 gap-3 rounded-lg border bg-card p-4 text-center">
            <div>
              <dt className="text-xs text-muted-foreground">Slots</dt>
              <dd className="text-xl font-semibold tabular-nums">{totalSlots}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Active locations</dt>
              <dd className="text-xl font-semibold tabular-nums">{activeLocations}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Meeting capacity</dt>
              <dd className="text-xl font-semibold tabular-nums">{totalSlots * activeLocations}</dd>
            </div>
          </dl>
          <WindowManager
            key={current.id}
            eventId={current.id}
            timeZone={current.timeZone}
            startsOn={current.startsOn}
            endsOn={current.endsOn}
            windows={windows}
          />
          <LocationManager key={`loc-${current.id}`} eventId={current.id} locations={locations} />
        </>
      )}
    </div>
  );
}
