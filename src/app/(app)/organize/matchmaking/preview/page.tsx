import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, CalendarDays, SearchX, TriangleAlert, UserSearch } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { EventPicker } from "@/components/interests/event-picker";
import { PreviewCard } from "@/components/matchmaking/preview-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requireOrganizer } from "@/lib/auth/session";
import { getManagedEventContext } from "@/lib/interests/context";
import { RECOMMENDATION_LIMIT } from "@/lib/domain/matching";
import { previewInput } from "@/lib/domain/matchmaking-settings";
import { loadPreview, searchAttendees, type PreviewData } from "@/lib/organizer/matchmaking";

export const metadata: Metadata = { title: "Preview recommendations" };

const first = (value: string | string[] | undefined) => (typeof value === "string" ? value : "");

/** Any organizer role (owner, admin, staff) may preview. Nothing here changes data. */
export default async function Page({ searchParams }: PageProps<"/organize/matchmaking/preview">) {
  const user = await requireOrganizer();
  const query = await searchParams;
  const { events, eventId } = await getManagedEventContext(user.id, first(query.event) || null);

  const back = (
    <Button asChild variant="ghost" className="-ml-3 h-11 sm:h-9">
      <Link href={eventId ? `/organize/matchmaking?event=${eventId}` : "/organize/matchmaking"}>
        <ArrowLeft aria-hidden="true" />
        Matchmaking settings
      </Link>
    </Button>
  );

  if (!eventId) {
    return (
      <div className="space-y-6">
        {back}
        <h1 className="text-2xl font-semibold tracking-tight">Preview recommendations</h1>
        <EmptyState icon={CalendarDays} title="No events yet" description="Create an event first." />
      </div>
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
    <div className="space-y-6">
      {back}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Preview recommendations</h1>
          <p className="text-sm text-muted-foreground">
            See what an attendee of <span className="font-medium text-foreground">{current?.name}</span> is offered, without signing in as them.
          </p>
        </div>
        <EventPicker events={events} selectedId={eventId} action="/organize/matchmaking/preview" />
      </div>

      {previewFailed ? (
        <EmptyState
          icon={TriangleAlert}
          title="Could not load this preview"
          description="That person is not a joined attendee of this event, or something went wrong. Pick someone from the list."
          action={
            <Button asChild variant="outline" className="h-11 sm:h-9">
              <Link href={`/organize/matchmaking/preview?event=${eventId}`}>Choose another attendee</Link>
            </Button>
          }
        />
      ) : preview ? (
        <section aria-label={`Recommendations for ${preview.attendee.name}`} className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">Recommended for {preview.attendee.name}</h2>
            <p className="text-sm text-muted-foreground">
              {preview.attendee.groupName ? `Group: ${preview.attendee.groupName}. ` : "No group. "}
              Ranked with this event&apos;s weights ({preview.weights.sharedInterest} / {preview.weights.offerMeetsSeek} /{" "}
              {preview.weights.groupPair}), top {RECOMMENDATION_LIMIT}. Their private blocks, saves and skips are not applied, so the list can
              differ slightly from what they see.
            </p>
          </div>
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
            <ul className="grid gap-3 sm:grid-cols-2">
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
          <Button asChild variant="outline" className="h-11 sm:h-9">
            <Link href={`/organize/matchmaking/preview?event=${eventId}`}>Choose another attendee</Link>
          </Button>
        </section>
      ) : (
        <section aria-label="Choose an attendee" className="space-y-4">
          <form action="/organize/matchmaking/preview" method="get" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="event" value={eventId} />
            <div className="grid gap-1.5">
              <Label htmlFor="attendee-search">Search attendees by name</Label>
              <Input id="attendee-search" name="q" type="search" defaultValue={term} maxLength={100} className="h-11 w-64 max-w-full sm:h-9" />
            </div>
            <Button type="submit" className="h-11 sm:h-9">
              Search
            </Button>
          </form>

          {searchFailed ? (
            <EmptyState icon={TriangleAlert} title="Could not search attendees" description="Refresh the page to try again." headingLevel="h2" />
          ) : results.length === 0 ? (
            <EmptyState
              icon={UserSearch}
              title="No attendees found"
              description={term ? `Nobody in this event has a name containing "${term}".` : "This event has no attendees yet."}
              headingLevel="h2"
            />
          ) : (
            <ul aria-label="Attendees" className="divide-y rounded-xl border">
              {results.map((person) => (
                <li key={person.id}>
                  <Link
                    href={`/organize/matchmaking/preview?event=${eventId}&attendee=${person.id}`}
                    className="flex min-h-11 flex-col justify-center px-4 py-2 outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    <span className="font-medium">
                      {person.name}
                      <span className="sr-only">, preview recommendations</span>
                    </span>
                    {person.company && <span className="text-sm text-muted-foreground">{person.company}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm text-muted-foreground">Shows up to 20 people. Search to narrow the list.</p>
        </section>
      )}
    </div>
  );
}
