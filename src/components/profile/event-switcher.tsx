import { switchEvent } from "@/app/(app)/event-actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

type EventSwitcherProps = {
  events: { id: string; name: string }[];
  currentId: string;
};

/** Picks which joined event the profile page shows. Works without JavaScript (plain form post). */
export function EventSwitcher({ events, currentId }: EventSwitcherProps) {
  if (events.length < 2) return null;
  return (
    <form action={switchEvent} className="flex flex-wrap items-end gap-2">
      <div className="space-y-1.5">
        <Label htmlFor="event-switcher">Event</Label>
        <select
          id="event-switcher"
          name="eventId"
          defaultValue={currentId}
          className="h-9 min-w-48 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {events.map((event) => (
            <option key={event.id} value={event.id}>
              {event.name}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" variant="outline">
        Switch event
      </Button>
    </form>
  );
}
