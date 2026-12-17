import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { ACTIONS } from "@/config/copy";

type EventPickerProps = {
  events: { id: string; name: string }[];
  selectedId: string;
  /**
   * A page path: the form is a plain GET to `<path>?event=<id>` (works without JavaScript; the page
   * checks the id against RLS). Or a server action that stores the choice (the attendee's current event).
   */
  action: string | ((formData: FormData) => void | Promise<void>);
  /** Field name: `event` for GET pages, `eventId` for the server action. */
  name?: string;
};

/** "Event: [select] Switch event". Hidden when there is only one event to pick. The one picker the whole app uses. */
export function EventPicker({ events, selectedId, action, name }: EventPickerProps) {
  if (events.length < 2) return null;
  const isPath = typeof action === "string";
  return (
    <form action={action} method={isPath ? "get" : undefined} className="flex flex-wrap items-end gap-2">
      <div className="grid gap-1.5">
        <Label htmlFor="event-picker">Event</Label>
        <NativeSelect id="event-picker" name={name ?? (isPath ? "event" : "eventId")} defaultValue={selectedId} className="min-w-48">
          {events.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <Button type="submit" variant="outline">
        {ACTIONS.switchEvent}
      </Button>
    </form>
  );
}
