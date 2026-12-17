import { switchEvent } from "@/app/(app)/event-actions";
import { EventPicker } from "@/components/event-picker";

type EventSwitcherProps = {
  events: { id: string; name: string }[];
  currentId: string;
};

/** Picks which joined event the profile page shows (the shared picker, posting to the `switchEvent` action). */
export function EventSwitcher({ events, currentId }: EventSwitcherProps) {
  return <EventPicker events={events} selectedId={currentId} action={switchEvent} />;
}
