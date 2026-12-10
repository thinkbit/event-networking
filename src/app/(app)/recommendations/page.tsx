import type { Metadata } from "next";
import Link from "next/link";
import { Bookmark, CalendarDays, SearchX, Sparkles, Tags } from "lucide-react";

import { PersonCard } from "@/components/directory/person-card";
import { EmptyState } from "@/components/empty-state";
import { ReasonList } from "@/components/recommendations/reason-list";
import { RecommendationActions } from "@/components/recommendations/recommendation-actions";
import { RestoreSkipped } from "@/components/recommendations/restore-skipped";
import { Button } from "@/components/ui/button";
import { getActiveAttendance, getPhotoUrls } from "@/lib/attendee/attendance";
import { loadRecommendations } from "@/lib/attendee/recommendations";
import { RECOMMENDATION_LIMIT } from "@/lib/domain/matching";
import { TAGS_TO_ADD } from "@/lib/domain/recommendations";

export const metadata: Metadata = { title: "Recommended" };

export default async function RecommendationsPage() {
  const { active } = await getActiveAttendance();

  if (!active) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Recommended for you</h1>
        <EmptyState
          icon={CalendarDays}
          title="Join an event to get recommendations"
          description="We suggest people to meet from the event you have joined."
          action={
            <Button asChild>
              <Link href="/">Join an event</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const { event, attendeeId } = active;
  const { people, hasNoTags, skippedCount, groupNames } = await loadRecommendations({ eventId: event.id, attendeeId });
  const photoUrls = await getPhotoUrls(people.map((p) => p.photoPath));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Recommended for you</h1>
          <p className="text-sm text-muted-foreground">
            {event.name}
            {people.length > 0 &&
              ` · ${people.length} ${people.length === 1 ? "person" : "people"}${people.length === RECOMMENDATION_LIMIT ? ` (top ${RECOMMENDATION_LIMIT})` : ""}`}
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href="/recommendations/saved">
            <Bookmark aria-hidden="true" />
            Saved
          </Link>
        </Button>
      </div>

      {people.length === 0 ? (
        hasNoTags ? (
          <EmptyState
            icon={Tags}
            title="Add tags to get matches"
            description="We match you with people by what you care about, offer and look for. Pick at least one on your profile:"
            action={
              <Button asChild>
                <Link href="/profile">Add tags on your profile</Link>
              </Button>
            }
          >
            <ul className="mt-4 space-y-2 text-left text-sm">
              {TAGS_TO_ADD.map((item) => (
                <li key={item.kind}>
                  <span className="font-medium">{item.title}</span>
                  <span className="text-muted-foreground">: {item.help}</span>
                </li>
              ))}
            </ul>
          </EmptyState>
        ) : skippedCount > 0 ? (
          <EmptyState
            icon={SearchX}
            title="You have seen everyone for now"
            description="You skipped the people who match you. Bring them back, or check again when more people join."
            action={<RestoreSkipped eventId={event.id} count={skippedCount} />}
          />
        ) : (
          <EmptyState
            icon={SearchX}
            title="No matches yet"
            description="Nobody who can meet you shares your interests or offers what you look for yet. Add more tags on your profile, check back as more people join, or browse everyone."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button asChild>
                  <Link href="/profile">Edit your tags</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/directory">Browse people</Link>
                </Button>
              </div>
            }
          />
        )
      ) : (
        <section aria-label="Recommended people" className="space-y-4">
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Sparkles aria-hidden="true" className="size-4" />
            Ranked by how well your interests, offers and needs fit. Each card says why.
          </p>
          <ul className="grid gap-3 sm:grid-cols-2">
            {people.map((person) => (
              <PersonCard
                key={person.id}
                id={person.id}
                name={person.name}
                jobTitle={person.jobTitle}
                company={person.company}
                groupName={person.groupId ? (groupNames.get(person.groupId) ?? null) : null}
                photoUrl={person.photoPath ? (photoUrls.get(person.photoPath) ?? null) : null}
                isSelf={false}
                tags={
                  <div className="space-y-3">
                    <ReasonList name={person.name} reasons={person.reasons} />
                    {/* z-10 keeps the buttons above the card's click-through profile link. */}
                    <div className="relative z-10">
                      <RecommendationActions eventId={event.id} personId={person.id} personName={person.name} mode="recommended" />
                    </div>
                  </div>
                }
              />
            ))}
          </ul>
          {skippedCount > 0 && (
            <div className="flex justify-center pt-2">
              <RestoreSkipped eventId={event.id} count={skippedCount} />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
