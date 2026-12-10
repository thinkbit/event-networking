import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Bookmark, CalendarDays, Handshake } from "lucide-react";

import { PersonCard } from "@/components/directory/person-card";
import { EmptyState } from "@/components/empty-state";
import { ReasonList } from "@/components/recommendations/reason-list";
import { RecommendationActions } from "@/components/recommendations/recommendation-actions";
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
        <h1 className="text-2xl font-semibold tracking-tight">Saved people</h1>
        <EmptyState
          icon={CalendarDays}
          title="Join an event to save people"
          description="Saved people belong to the event you have joined."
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
  const { people, groupNames } = await loadSaved({ eventId: event.id, attendeeId });
  const [photoUrls, canRequest] = await Promise.all([
    getPhotoUrls(people.map((p) => p.photoPath)),
    // The database decides (event open, group rules, blocks); one check per saved person.
    Promise.all(people.map((p) => canRequestMeeting(attendeeId, p.id))),
  ]);

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Button asChild variant="ghost" size="sm" className="-ml-3">
          <Link href="/recommendations">
            <ArrowLeft aria-hidden="true" />
            Recommended for you
          </Link>
        </Button>
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Saved people</h1>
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
            <Button asChild>
              <Link href="/recommendations">See recommendations</Link>
            </Button>
          }
        />
      ) : (
        <section aria-label="Saved people">
          <ul className="grid gap-3 sm:grid-cols-2">
            {people.map((person, index) => (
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
                    <div className="relative z-10 flex flex-wrap items-center gap-2">
                      {canRequest[index] ? (
                        <Button asChild size="sm">
                          <Link href={`/requests?to=${person.id}`} aria-label={`Request meeting with ${person.name}`}>
                            <Handshake aria-hidden="true" />
                            Request meeting
                          </Link>
                        </Button>
                      ) : (
                        <Button size="sm" disabled title="Meeting requests are not available right now (event not open or group rules).">
                          <Handshake aria-hidden="true" />
                          Request meeting
                        </Button>
                      )}
                      <RecommendationActions eventId={event.id} personId={person.id} personName={person.name} mode="saved" />
                    </div>
                  </div>
                }
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
