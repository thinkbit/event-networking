import { ErrorBlock } from "@/components/error-block";
import { TagChips } from "@/components/interests/tag-chips";
import { TagPicker } from "@/components/interests/tag-picker";
import { Section } from "@/components/page/section";
import { loadMyAnswerIds } from "@/lib/interests/onboarding";
import { loadAttendeeTags, loadEventTags } from "@/lib/interests/tags";

type ProfileTagsSectionProps = { eventId: string; attendeeId: string };

/** "Interests & intents" block of /profile: what the attendee shows, and the picker to change it. */
export async function ProfileTagsSection({ eventId, attendeeId }: ProfileTagsSectionProps) {
  const [{ categories, error }, selection, answerIds] = await Promise.all([
    loadEventTags(eventId),
    loadAttendeeTags(attendeeId),
    loadMyAnswerIds(attendeeId),
  ]);

  if (error) {
    return (
      <ErrorBlock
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
      <Section
        title="On your profile"
        description="Other attendees see these and can filter the directory by them."
        className="h-fit"
      >
        <TagChips selection={selection} tags={tagNames} emptyText="You have not picked any tags yet." />
      </Section>
      <Section
        title="Interests & intents"
        description="Pick up to 10 tags of each kind. A tag can be something you offer or something you look for, not both."
      >
        {/* Keyed by the onboarding answers (NET-03-5): saving them changes interests from outside the picker. */}
        <TagPicker key={answerIds.join(",")} eventId={eventId} categories={categories} initial={selection} />
      </Section>
    </div>
  );
}
