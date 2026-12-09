import Link from "next/link";

import { Button } from "@/components/ui/button";
import { dashboardHref } from "@/lib/dashboard/input";
import type { ManagedEvent } from "@/lib/dashboard/queries";
import { formatDayLabel } from "@/lib/domain/dashboard";

type EventPickerProps = {
  events: readonly ManagedEvent[];
  activeEventId: string;
};

/** Links (no client JS): every event the user manages. Hidden when there is only one. */
export function EventPicker({ events, activeEventId }: EventPickerProps) {
  if (events.length < 2) return null;
  return (
    <nav aria-label="Events" className="flex flex-wrap gap-2">
      {events.map((event) => (
        <Button
          key={event.id}
          asChild
          size="sm"
          variant={event.id === activeEventId ? "default" : "outline"}
        >
          <Link
            href={dashboardHref(event.id, null)}
            aria-current={event.id === activeEventId ? "page" : undefined}
          >
            {event.name}
          </Link>
        </Button>
      ))}
    </nav>
  );
}

type DayFilterProps = {
  eventId: string;
  days: readonly string[];
  /** null = all days. */
  selectedDay: string | null;
};

/** "All days" or one event day. Server-rendered links, so the figures come from the server. */
export function DayFilter({ eventId, days, selectedDay }: DayFilterProps) {
  const options: Array<{ day: string | null; label: string }> = [
    { day: null, label: "All days" },
    ...days.map((day) => ({ day, label: formatDayLabel(day) })),
  ];
  return (
    <nav aria-label="Show figures for" className="flex flex-wrap gap-2">
      {options.map((option) => {
        const active = option.day === selectedDay;
        return (
          <Button key={option.day ?? "all"} asChild size="sm" variant={active ? "default" : "outline"}>
            <Link href={dashboardHref(eventId, option.day)} aria-current={active ? "page" : undefined}>
              {option.label}
            </Link>
          </Button>
        );
      })}
    </nav>
  );
}
