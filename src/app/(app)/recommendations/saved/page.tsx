import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Bookmark, CalendarDays } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { RecommendationCard } from "@/components/recommendations/recommendation-card";
import { PAGE_TITLE_ID, TOUCH_TARGET } from "@/components/recommendations/styles";
import { Button } from "@/components/ui/button";
import { getActiveAttendance, getPhotoUrls } from "@/lib/attendee/attendance";
import { canRequestMeeting } from "@/lib/attendee/directory";
import { loadSaved } from "@/lib/attendee/recommendations";

export const metadata: Metadata = { title: "Saved people" };

export default async function SavedPage() {
  const { active } = await getActiveAttendance();

  if (!active) {
    return (
      <div className="space-y-6">
        <h1 id={PAGE_TITLE_ID} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">Saved people</h1>
        <EmptyState
          icon={CalendarDays}
          title="Join an event to save people"
          description="Saved people belong to the event you have joined."
          action={
            <Button asChild className={TOUCH_TARGET}>
              <Link href="/">Join an event</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const { event, attendeeId } = active;
  const { people, groupNames } = await loadSaved({ eventId: event.id, attendeeId });
  const [photoUrls, canRequest] = await Promise.all([
    getPhotoUrls(people.map((p) => p.photoPath)),
    // The database decides (event open, group rules, blocks); one check per saved person.
    Promise.all(people.map((p) => canRequestMeeting(attendeeId, p.id))),
  ]);

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Button asChild variant="ghost" size="sm" className={`${TOUCH_TARGET} -ml-3`}>
          <Link href="/recommendations">
            <ArrowLeft aria-hidden="true" />
            Recommended for you
          </Link>
        </Button>
        <div className="space-y-1">
          <h1 id={PAGE_TITLE_ID} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
            Saved people
          </h1>
          <p className="text-sm text-muted-foreground">
            {event.name}
            {people.length > 0 && ` · ${people.length} saved`}
          </p>
        </div>
      </div>

      {people.length === 0 ? (
        <EmptyState
          icon={Bookmark}
          title="Nobody saved yet"
          description="Save people from your recommendations to find them here and request a meeting later."
          action={
            <Button asChild className={TOUCH_TARGET}>
              <Link href="/recommendations">See recommendations</Link>
            </Button>
          }
        />
      ) : (
        <section aria-label="Saved people">
          <ul className="grid gap-3 sm:grid-cols-2">
            {people.map((person, index) => (
              <RecommendationCard
                key={person.id}
                person={person}
                eventId={event.id}
                mode="saved"
                canRequest={canRequest[index]}
                groupName={person.groupId ? (groupNames.get(person.groupId) ?? null) : null}
                photoUrl={person.photoPath ? (photoUrls.get(person.photoPath) ?? null) : null}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
