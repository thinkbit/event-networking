import { TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { TagChips } from "@/components/interests/tag-chips";
import { TagPicker } from "@/components/interests/tag-picker";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { loadAttendeeTags, loadEventTags } from "@/lib/interests/tags";

type ProfileTagsSectionProps = { eventId: string; attendeeId: string };

/** "Interests & intents" block of /profile: what the attendee shows, and the picker to change it. */
export async function ProfileTagsSection({ eventId, attendeeId }: ProfileTagsSectionProps) {
  const [{ categories, error }, selection] = await Promise.all([loadEventTags(eventId), loadAttendeeTags(attendeeId)]);

  if (error) {
    return (
      <EmptyState
        icon={TriangleAlert}
        title="Could not load tags"
        description="Something went wrong while loading this event's tags. Refresh the page to try again."
      />
    );
  }

  const tagNames = new Map(
    categories.flatMap((c) => c.tags.map((t) => [t.id, { name: t.name, archived: t.archived }] as const)),
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <Card className="h-fit">
        <CardHeader>
          <CardTitle>On your profile</CardTitle>
          <CardDescription>Other attendees see these and can filter the directory by them.</CardDescription>
        </CardHeader>
        <CardContent>
          <TagChips selection={selection} tags={tagNames} emptyText="You have not picked any tags yet." />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Interests & intents</CardTitle>
          <CardDescription>
            Pick up to 10 tags of each kind. A tag can be something you offer or something you look for, not both.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TagPicker eventId={eventId} categories={categories} initial={selection} />
        </CardContent>
      </Card>
    </div>
  );
}
