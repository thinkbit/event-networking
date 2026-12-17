import type { Metadata } from "next";
import Link from "next/link";
import { Bookmark, CalendarDays } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Page, PageHeader } from "@/components/page/page";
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
      <Page>
        <PageHeader breadcrumbs={[{ label: "Recommended for you", href: "/recommendations" }, { label: "Saved people" }]} title="Saved people" titleId={PAGE_TITLE_ID} />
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
      </Page>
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
    <Page>
      <PageHeader
        breadcrumbs={[{ label: "Recommended for you", href: "/recommendations" }, { label: "Saved people" }]}
        title="Saved people"
        titleId={PAGE_TITLE_ID}
        description={
          <>
            {event.name}
            {people.length > 0 && ` · ${people.length} saved`}
          </>
        }
      />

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
    </Page>
  );
}
