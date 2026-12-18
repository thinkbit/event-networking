import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Handshake, MessageSquare, Users } from "lucide-react";
import { z } from "zod";

import { Breadcrumbs, Page } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { GroupBadge } from "@/components/brand/group-badge";
import { ProfileCard } from "@/components/profile/profile-card";
import { TagList } from "@/components/profile/tag-list";
import { Button } from "@/components/ui/button";
import { BlockDialog } from "@/components/safety/block-dialog";
import { ReportDialog } from "@/components/safety/report-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { getActiveAttendance, getPhotoUrl } from "@/lib/attendee/attendance";
import { canRequestMeeting, loadPerson, loadTaxonomy } from "@/lib/attendee/directory";
import { canMessage } from "@/lib/attendee/messages";

export const metadata: Metadata = { title: "Profile" };

/**
 * An attendee's profile inside the CURRENT event. The id must belong to that event and be visible
 * to the caller (attendee_directory applies visibility and blocks); anything else is a plain 404,
 * so a profile URL from another event or of a hidden attendee reveals nothing.
 */
export default async function PersonPage({ params }: PageProps<"/directory/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const { active } = await getActiveAttendance();
  if (!active) notFound();

  const person = await loadPerson(active.event.id, id);
  if (!person) notFound();

  const isSelf = person.id === active.attendeeId;
  const [{ groups, tags }, photoUrl, canRequest, canChat] = await Promise.all([
    loadTaxonomy(active.event.id),
    getPhotoUrl(person.photoPath),
    isSelf ? Promise.resolve(false) : canRequestMeeting(active.attendeeId, person.id),
    // Chat opens once a meeting between you is accepted; until then there is no Message button.
    isSelf ? Promise.resolve(false) : canMessage(active.attendeeId, person.id),
  ]);

  const tagNames = new Map(tags.map((t) => [t.id, t.name]));
  const names = (ids: string[]) => ids.flatMap((tagId) => tagNames.get(tagId) ?? []).sort((a, b) => a.localeCompare(b));
  const groupName = person.groupId ? groups.find((g) => g.id === person.groupId)?.name : null;
  const hasTags = person.tags.interest.length + person.tags.offer.length + person.tags.seek.length > 0;

  return (
    <Page width="narrow">
      <Breadcrumbs items={[{ label: "People", href: "/directory" }, { label: person.name }]} />

      <Card>
        <CardContent className="space-y-6">
          <ProfileCard
            name={person.name}
            jobTitle={person.jobTitle}
            company={person.company}
            bio={person.bio}
            links={person.links}
            photoUrl={photoUrl}
            seed={person.id}
            headingLevel="h1"
          />

          {groupName && (
            <p className="flex items-center gap-2 text-sm">
              <Users aria-hidden="true" className="size-4 text-muted-foreground" />
              <span className="text-muted-foreground">Group:</span>
              <GroupBadge name={groupName} />
            </p>
          )}

          {hasTags ? (
            <div className="space-y-4">
              <TagList kind="interest" names={names(person.tags.interest)} />
              <TagList kind="offer" names={names(person.tags.offer)} />
              <TagList kind="seek" names={names(person.tags.seek)} />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No tags yet.</p>
          )}
        </CardContent>
      </Card>

      {isSelf ? (
        <p className="text-sm text-muted-foreground">
          This is how other attendees see you.{" "}
          <Link href="/profile" className="font-medium text-foreground underline underline-offset-4">
            Edit your profile
          </Link>
        </p>
      ) : (
        <Section title={`Meet ${person.name}`}>
          <div className="flex flex-wrap gap-3">
            {canRequest && (
              <Button asChild>
                <Link href={`/requests?to=${person.id}`}>
                  <Handshake aria-hidden="true" />
                  Request meeting
                </Link>
              </Button>
            )}
            {canChat && (
              <Button asChild variant={canRequest ? "outline" : "default"}>
                <Link href={`/messages/${person.id}`}>
                  <MessageSquare aria-hidden="true" />
                  Message
                </Link>
              </Button>
            )}
          </div>
          {!canRequest && (
            <p className="text-sm text-muted-foreground">
              Meeting requests with this person are not available right now. This can be because of the event&apos;s
              group rules or because the event is not open.
            </p>
          )}
          {!canChat && (
            <p className="text-sm text-muted-foreground">You can message {person.name} once your meeting is accepted.</p>
          )}
        </Section>
      )}

      {!isSelf && (
        <Section
          title="Safety"
          description={`Block ${person.name} to stop seeing each other. Report them to tell the organizers. Neither tells ${person.name}.`}
          contentClassName="flex flex-wrap gap-3"
        >
          <BlockDialog eventId={active.event.id} attendeeId={person.id} name={person.name} />
          <ReportDialog eventId={active.event.id} attendeeId={person.id} name={person.name} />
        </Section>
      )}
    </Page>
  );
}
