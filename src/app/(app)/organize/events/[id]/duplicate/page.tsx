import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DuplicateEventScreen } from "@/components/events/duplicate-event-screen";
import { canEditEvents } from "@/lib/domain/events";
import { loadDuplicateSource } from "@/lib/organizer/duplicate";
import { loadOrganizerEvent } from "@/lib/organizer/events";

export const metadata: Metadata = { title: "Duplicate event" };

/** NET-01-5: copy an event's set-up into a new draft (owners and admins of its org). */
export default async function DuplicateEventPage({ params }: PageProps<"/organize/events/[id]/duplicate">) {
  const { id } = await params;
  // Unknown ids and events of other organizations look the same: not found.
  const found = await loadOrganizerEvent(id);
  if (!found) notFound();
  const { event, role, orgName } = found;
  const { counts, windowDays } = await loadDuplicateSource(event.id);

  return (
    <DuplicateEventScreen
      event={event}
      orgName={orgName}
      canDuplicate={canEditEvents(role)}
      counts={counts}
      windowDays={windowDays}
    />
  );
}
