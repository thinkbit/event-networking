import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, SearchX, UserSearch } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ErrorBlock } from "@/components/error-block";
import { EventPicker } from "@/components/event-picker";
import { PreviewCard } from "@/components/matchmaking/preview-card";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/forms/form";
import { Input } from "@/components/ui/input";
import { ItemList } from "@/components/item-list";
import { ACTIONS } from "@/config/copy";
import { requireOrganizer } from "@/lib/auth/session";
import { getManagedEventContext } from "@/lib/interests/context";
import { RECOMMENDATION_LIMIT } from "@/lib/domain/matching";
import { previewInput } from "@/lib/domain/matchmaking-settings";
import { loadPreview, searchAttendees, type PreviewData } from "@/lib/organizer/matchmaking";

export const metadata: Metadata = { title: "Preview recommendations" };

const first = (value: string | string[] | undefined) => (typeof value === "string" ? value : "");

/** Any organizer role (owner, admin, staff) may preview. Nothing here changes data. */
export default async function PreviewPage({ searchParams }: PageProps<"/organize/matchmaking/preview">) {
  const user = await requireOrganizer();
  const query = await searchParams;
  const { events, eventId } = await getManagedEventContext(user.id, first(query.event) || null);

  const crumbs = [
    { label: "Matchmaking", href: eventId ? `/organize/matchmaking?event=${eventId}` : "/organize/matchmaking" },
    { label: "Preview recommendations" },
  ];

  if (!eventId) {
    return (
      <Page>
        <PageHeader title="Preview recommendations" breadcrumbs={crumbs} />
        <EmptyState icon={CalendarDays} title="No events yet" description="Create an event first." />
      </Page>
    );
  }

  const term = first(query.q).trim().slice(0, 100);
  const chosen = previewInput.safeParse({ eventId, attendeeId: first(query.attendee) });

  let preview: PreviewData | null = null;
  let previewFailed = false;
  if (chosen.success) {
    try {
      preview = await loadPreview(chosen.data);
    } catch {
      previewFailed = true;
    }
  }

  let results: { id: string; name: string; company: string | null }[] = [];
  let searchFailed = false;
  if (!chosen.success) {
    try {
      results = await searchAttendees({ eventId, term });
    } catch {
      searchFailed = true;
    }
  }

  const current = events.find((e) => e.id === eventId);

  return (
    <Page>
      <PageHeader
        title="Preview recommendations"
        breadcrumbs={crumbs}
        description={
          <>
            See what an attendee of <span className="font-medium text-foreground">{current?.name}</span> is offered, without signing in as
            them.
          </>
        }
        actions={<EventPicker events={events} selectedId={eventId} action="/organize/matchmaking/preview" />}
      />

      {previewFailed ? (
        <ErrorBlock
          title="Could not load this preview"
          description="That person is not a joined attendee of this event, or something went wrong. Pick someone from the list."
          action={
            <Button asChild variant="outline">
              <Link href={`/organize/matchmaking/preview?event=${eventId}`}>Choose another attendee</Link>
            </Button>
          }
        />
      ) : preview ? (
        <Section
          variant="plain"
          title={`Recommended for ${preview.attendee.name}`}
          description={
            <>
              {preview.attendee.groupName ? `Group: ${preview.attendee.groupName}. ` : "No group. "}
              Ranked with this event&apos;s weights ({preview.weights.sharedInterest} / {preview.weights.offerMeetsSeek} /{" "}
              {preview.weights.groupPair}), top {RECOMMENDATION_LIMIT}. Their private blocks, saves and skips are not applied, so the list can
              differ slightly from what they see.
            </>
          }
          actions={
            <Button asChild variant="outline">
              <Link href={`/organize/matchmaking/preview?event=${eventId}`}>Choose another attendee</Link>
            </Button>
          }
        >
          {preview.people.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title={preview.attendee.hasNoTags ? "No tags picked yet" : "No matches yet"}
              description={
                preview.attendee.hasNoTags
                  ? "This attendee has not picked any interests, offers or needs, so nobody matches and nobody is featured unless pinned to their group."
                  : "Nobody who can meet this attendee shares their interests or offers what they look for."
              }
              headingLevel="h3"
            />
          ) : (
            <ul aria-label={`Recommendations for ${preview.attendee.name}`} className="grid gap-3 sm:grid-cols-2">
              {preview.people.map((person, index) => (
                <PreviewCard
                  key={person.id}
                  person={person}
                  rank={index + 1}
                  groupName={person.groupId ? (preview.groupNames.get(person.groupId) ?? null) : null}
                />
              ))}
            </ul>
          )}
        </Section>
      ) : (
        <Section variant="plain" title="Choose an attendee" description="Shows up to 20 people. Search to narrow the list.">
          <form action="/organize/matchmaking/preview" method="get" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="event" value={eventId} />
            <Field id="attendee-search" label="Search attendees by name" className="w-64 max-w-full">
              <Input name="q" type="search" defaultValue={term} maxLength={100} />
            </Field>
            <Button type="submit">{ACTIONS.search}</Button>
          </form>

          {searchFailed ? (
            <ErrorBlock title="Could not search attendees" description="Refresh the page to try again." />
          ) : results.length === 0 ? (
            <EmptyState
              icon={UserSearch}
              title="No attendees found"
              description={term ? `Nobody in this event has a name containing "${term}".` : "This event has no attendees yet."}
              headingLevel="h3"
            />
          ) : (
            <ItemList label="Attendees">
              {results.map((person) => (
                <li key={person.id}>
                  <Link
                    href={`/organize/matchmaking/preview?event=${eventId}&attendee=${person.id}`}
                    className="flex min-h-11 flex-col justify-center rounded-xl px-4 py-2 outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    <span className="font-medium">
                      {person.name}
                      <span className="sr-only">, preview recommendations</span>
                    </span>
                    {person.company && <span className="text-sm text-muted-foreground">{person.company}</span>}
                  </Link>
                </li>
              ))}
            </ItemList>
          )}
        </Section>
      )}
    </Page>
  );
}
