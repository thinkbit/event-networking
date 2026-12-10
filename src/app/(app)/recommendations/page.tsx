import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, SearchX, Sparkles, Tags } from "lucide-react";

import { PersonCard } from "@/components/directory/person-card";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { getActiveAttendance, getPhotoUrls } from "@/lib/attendee/attendance";
import { loadRecommendations } from "@/lib/attendee/recommendations";
import { RECOMMENDATION_LIMIT } from "@/lib/domain/matching";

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
  const { people, hasNoTags, groupNames } = await loadRecommendations({ eventId: event.id, attendeeId });
  const photoUrls = await getPhotoUrls(people.map((p) => p.photoPath));

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Recommended for you</h1>
        <p className="text-sm text-muted-foreground">
          {event.name}
          {people.length > 0 && ` · ${people.length} ${people.length === 1 ? "person" : "people"}${people.length === RECOMMENDATION_LIMIT ? " (top " + RECOMMENDATION_LIMIT + ")" : ""}`}
        </p>
      </div>

      {people.length === 0 ? (
        hasNoTags ? (
          <EmptyState
            icon={Tags}
            title="Tell us what you offer and look for"
            description="Pick your interests, what you offer and what you look for. We match you with people who fit."
            action={
              <Button asChild>
                <Link href="/profile">Add your tags</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={SearchX}
            title="No matches yet"
            description="Nobody who can meet you shares your interests or offers what you look for yet. Check back as more people join, or browse everyone."
            action={
              <Button asChild variant="outline">
                <Link href="/directory">Browse people</Link>
              </Button>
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
                  <ul aria-label={`Why ${person.name} matches`} className="list-disc space-y-1 pl-4 text-sm">
                    {person.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                }
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
