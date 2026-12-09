import type { Metadata } from "next";
import Link from "next/link";
import { CalendarPlus, SearchX, TriangleAlert, Users } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { DirectoryTagFilter } from "@/components/interests/directory-tag-filter";
import { TagChips } from "@/components/interests/tag-chips";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { emptySelection, filterByTag, TAG_KINDS } from "@/lib/domain/tags";
import { getAttendeeContext } from "@/lib/interests/context";
import { loadEventAttendeeTags, loadEventTags } from "@/lib/interests/tags";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "People" };

function single(value: string | string[] | undefined): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

export default async function Page({ searchParams }: PageProps<"/directory">) {
  const user = await requireUser();
  const context = await getAttendeeContext(user.id);

  if (!context) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">People</h1>
        <EmptyState
          icon={CalendarPlus}
          title="Join an event first"
          description="The directory shows the people of an event you joined."
          action={
            <Button asChild variant="outline">
              <Link href="/">My events</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const params = await searchParams;
  const supabase = await createClient();
  // Other attendees are read only through attendee_directory (visibility and blocks applied by RLS).
  const [{ data: people, error }, { categories }, tagsByAttendee] = await Promise.all([
    supabase
      .from("attendee_directory")
      .select("id, name, company, job_title")
      .eq("event_id", context.eventId)
      .neq("id", context.attendeeId)
      .order("name"),
    loadEventTags(context.eventId),
    loadEventAttendeeTags(context.eventId),
  ]);

  const tagNames = new Map(
    categories.flatMap((c) => c.tags.map((t) => [t.id, { name: t.name, archived: t.archived }] as const)),
  );
  const requestedTag = single(params.tag);
  const tagId = requestedTag && tagNames.has(requestedTag) ? requestedTag : null;
  const requestedKind = single(params.kind);
  const kind = TAG_KINDS.find((k) => k === requestedKind) ?? null;

  const withTags = (people ?? []).map((p) => ({ ...p, tags: tagsByAttendee.get(p.id) ?? emptySelection() }));
  const shown = filterByTag(withTags, { tagId, kind });
  const filtering = tagId !== null || kind !== null;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">People</h1>
        <p className="text-sm text-muted-foreground">
          Attendees of <span className="font-medium text-foreground">{context.eventName}</span>. Filter by what they are
          interested in, offer or look for.
        </p>
      </div>

      <DirectoryTagFilter categories={categories} tagId={tagId} kind={kind} />

      {error ? (
        <EmptyState
          icon={TriangleAlert}
          title="Could not load people"
          description="Something went wrong while loading the directory. Refresh the page to try again."
        />
      ) : shown.length === 0 ? (
        filtering ? (
          <EmptyState
            icon={SearchX}
            title="Nobody matches this filter"
            description="Try another tag, or clear the filter."
            action={
              <Button asChild variant="outline">
                <Link href="/directory">Clear filter</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState icon={Users} title="No one here yet" description="Other attendees appear here once they join." />
        )
      ) : (
        <>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {shown.length} {shown.length === 1 ? "person" : "people"}
          </p>
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {shown.map((person) => (
              <li key={person.id}>
                <Card className="h-full">
                  <CardHeader>
                    <CardTitle>{person.name}</CardTitle>
                    {(person.job_title || person.company) && (
                      <CardDescription>{[person.job_title, person.company].filter(Boolean).join(" · ")}</CardDescription>
                    )}
                  </CardHeader>
                  <CardContent>
                    <TagChips selection={person.tags} tags={tagNames} emptyText="No tags yet." />
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
