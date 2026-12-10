import type { Metadata } from "next";
import Link from "next/link";
import { Ban, CalendarDays, CircleCheck } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ProfileTagsSection } from "@/components/interests/profile-tags-section";
import { CompletenessMeter } from "@/components/profile/completeness-meter";
import { EventSwitcher } from "@/components/profile/event-switcher";
import { PhotoForm } from "@/components/profile/photo-form";
import { VisibilityForm } from "@/components/profile/visibility-form";
import { ProfileCard } from "@/components/profile/profile-card";
import { ProfileForm } from "@/components/profile/profile-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getActiveAttendance, getPhotoUrl } from "@/lib/attendee/attendance";
import { profileCompleteness } from "@/lib/domain/profile";
import { formatEventDates } from "@/lib/format";

export const metadata: Metadata = { title: "My profile" };

export default async function ProfilePage({ searchParams }: PageProps<"/profile">) {
  const { active, all } = await getActiveAttendance();
  const { joined } = await searchParams;

  if (!active) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">My profile</h1>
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
      </div>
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">My profile</h1>
          <p className="text-sm text-muted-foreground">
            {event.name} · {formatEventDates(event.startsOn, event.endsOn)}
          </p>
        </div>
        <EventSwitcher events={all.map((a) => ({ id: a.event.id, name: a.event.name }))} currentId={event.id} />
      </div>

      {(joined === "new" || joined === "already") && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-md border border-brand/30 bg-accent px-3 py-2 text-sm"
        >
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-brand" />
          {joined === "new"
            ? `You joined ${event.name}. Complete your profile so people can find you.`
            : `You are already in ${event.name}. Nothing changed.`}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">
                <h2>Your profile</h2>
              </CardTitle>
              <CardDescription>This is what other attendees of this event see.</CardDescription>
            </CardHeader>
            <CardContent>
              <ProfileCard
                name={profile.name}
                jobTitle={profile.jobTitle}
                company={profile.company}
                bio={profile.bio}
                links={profile.links}
                photoUrl={photoUrl}
              />
            </CardContent>
          </Card>

          <Card>
            <CardContent>
              <CompletenessMeter completeness={completeness} />
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">
                <h2>Edit profile</h2>
              </CardTitle>
              <CardDescription>Changes apply to {event.name} only.</CardDescription>
            </CardHeader>
            <CardContent>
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
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">
                <h2>Photo</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <PhotoForm key={attendeeId} attendeeId={attendeeId} name={profile.name} currentPhotoUrl={photoUrl} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">
                <h2>Who can see my profile</h2>
              </CardTitle>
              <CardDescription>
                Applies to the directory and search of {event.name}. Organizers can always see attendees.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <VisibilityForm key={`${attendeeId}-${profile.visibility}`} attendeeId={attendeeId} initial={profile.visibility} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">
                <h2>Blocked people</h2>
              </CardTitle>
              <CardDescription>
                People you blocked in {event.name} cannot be found by you, and cannot find you.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline">
                <Link href="/profile/blocked">
                  <Ban aria-hidden="true" />
                  Manage blocked people
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      <section aria-label="Interests and intents">
        <ProfileTagsSection eventId={event.id} attendeeId={attendeeId} />
      </section>
    </div>
  );
}
