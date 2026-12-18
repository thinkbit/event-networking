import type { Metadata } from "next";
import Link from "next/link";
import { Ban, CalendarDays } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { ProfileOnboardingSection } from "@/components/interests/profile-onboarding-section";
import { ProfileTagsSection } from "@/components/interests/profile-tags-section";
import { CompletenessMeter } from "@/components/profile/completeness-meter";
import { EventSwitcher } from "@/components/profile/event-switcher";
import { PhotoForm } from "@/components/profile/photo-form";
import { VisibilityForm } from "@/components/profile/visibility-form";
import { ProfileCard } from "@/components/profile/profile-card";
import { ProfileForm } from "@/components/profile/profile-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { getActiveAttendance, getPhotoUrl } from "@/lib/attendee/attendance";
import { profileCompleteness } from "@/lib/domain/profile";
import { formatEventDates } from "@/lib/format";

export const metadata: Metadata = { title: "My profile" };

export default async function ProfilePage({ searchParams }: PageProps<"/profile">) {
  const { active, all } = await getActiveAttendance();
  const { joined } = await searchParams;

  if (!active) {
    return (
      <Page>
        <PageHeader title="My profile" />
        <EmptyState
          icon={CalendarDays}
          title="Join an event to build your profile"
          description="Your profile belongs to an event. Enter a join code or open your invite to get started."
          action={
            <Button asChild>
              <Link href="/">Join an event</Link>
            </Button>
          }
        />
      </Page>
    );
  }

  const { attendeeId, event, profile } = active;
  const photoUrl = await getPhotoUrl(profile.photoPath);
  // Interests and offer/seek are picked in NET-03, so this screen scores only what it can edit.
  const completeness = profileCompleteness(
    {
      name: profile.name,
      jobTitle: profile.jobTitle,
      company: profile.company,
      bio: profile.bio,
      photoPath: profile.photoPath,
      links: profile.links,
    },
    { includeTags: false },
  );

  return (
    <Page>
      <PageHeader
        title="My profile"
        description={`${event.name} · ${formatEventDates(event.startsOn, event.endsOn)}`}
        actions={<EventSwitcher events={all.map((a) => ({ id: a.event.id, name: a.event.name }))} currentId={event.id} />}
      />

      {(joined === "new" || joined === "already") && (
        <Notice variant="success">
          {joined === "new"
            ? `You joined ${event.name}. Complete your profile so people can find you.`
            : `You are already in ${event.name}. Nothing changed.`}
        </Notice>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="min-w-0 space-y-6">
          <Section title="Your profile" description="This is what other attendees of this event see.">
            <ProfileCard
              name={profile.name}
              jobTitle={profile.jobTitle}
              company={profile.company}
              bio={profile.bio}
              links={profile.links}
              photoUrl={photoUrl}
              seed={attendeeId}
            />
          </Section>

          <Card>
            <CardContent>
              <CompletenessMeter completeness={completeness} />
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Section title="Edit profile" description={`Changes apply to ${event.name} only.`}>
            <ProfileForm
              key={attendeeId}
              attendeeId={attendeeId}
              initial={{
                name: profile.name,
                jobTitle: profile.jobTitle ?? "",
                company: profile.company ?? "",
                bio: profile.bio ?? "",
                links: profile.links,
              }}
            />
          </Section>

          <Section title="Photo">
            <PhotoForm key={attendeeId} attendeeId={attendeeId} name={profile.name} currentPhotoUrl={photoUrl} />
          </Section>

          <Section
            title="Who can see my profile"
            description={`Applies to the directory and search of ${event.name}. Organizers can always see attendees.`}
          >
            <VisibilityForm key={`${attendeeId}-${profile.visibility}`} attendeeId={attendeeId} initial={profile.visibility} />
          </Section>

          <Section
            title="Blocked people"
            description={`People you blocked in ${event.name} cannot be found by you, and cannot find you.`}
          >
            <Button asChild variant="outline">
              <Link href="/profile/blocked">
                <Ban aria-hidden="true" />
                Manage blocked people
              </Link>
            </Button>
          </Section>
        </div>
      </div>

      <ProfileOnboardingSection eventId={event.id} attendeeId={attendeeId} />

      <section aria-label="Interests and intents">
        <ProfileTagsSection eventId={event.id} attendeeId={attendeeId} />
      </section>
    </Page>
  );
}
