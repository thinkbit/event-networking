import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

type EventPickerProps = {
  events: { id: string; name: string }[];
  selectedId: string;
  /** Page the form submits to (GET, ?event=<id>). */
  action: string;
};

/** Plain GET form so it works without JavaScript; the page validates the id against RLS. */
export function ScheduleEventPicker({ events, selectedId, action }: EventPickerProps) {
  if (events.length < 2) return null;
  return (
    <form action={action} method="get" className="flex flex-wrap items-end gap-2">
      <div className="grid gap-1.5">
        <Label htmlFor="schedule-event">Event</Label>
        <select
          id="schedule-event"
          name="event"
          defaultValue={selectedId}
          className="h-9 min-w-48 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {events.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" variant="outline">
        Show
      </Button>
    </form>
  );
}
