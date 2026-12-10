import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, EyeOff, SearchX, Users } from "lucide-react";

import { DirectoryFilterSheet } from "@/components/directory/directory-filter-sheet";
import {
  CarriedFilters,
  DirectoryFilterPanel,
  DirectorySearchBar,
  FilterFields,
} from "@/components/directory/directory-filters";
import { PersonCard } from "@/components/directory/person-card";
import { EmptyState } from "@/components/empty-state";
import { TagChips } from "@/components/interests/tag-chips";
import type { TagSelection } from "@/lib/domain/tags";
import { Button } from "@/components/ui/button";
import { getActiveAttendance, getPhotoUrls } from "@/lib/attendee/attendance";
import { loadDirectory } from "@/lib/attendee/directory";
import {
  activeFilterCount,
  companyOptions,
  directoryQuery,
  filterDirectory,
  hasActiveFilters,
  normalizeText,
  paginate,
  parseDirectoryParams,
} from "@/lib/domain/directory";

export const metadata: Metadata = { title: "People" };

export default async function DirectoryPage({ searchParams }: PageProps<"/directory">) {
  const { active } = await getActiveAttendance();

  if (!active) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">People</h1>
        <EmptyState
          icon={CalendarDays}
          title="Join an event to see who is there"
          description="The directory lists the attendees of the event you have joined."
          action={
            <Button asChild>
              <Link href="/">Join an event</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const { event, attendeeId, profile } = active;
  const { entries, groups, tags } = await loadDirectory(event.id);

  // Ignore filter values that do not belong to this event (e.g. a link from another event).
  const raw = parseDirectoryParams(await searchParams);
  const companies = companyOptions(entries);
  const filters = {
    ...raw.filters,
    company: companies.find((c) => normalizeText(c) === normalizeText(raw.filters.company)) ?? "",
    groupId: groups.some((g) => g.id === raw.filters.groupId) ? raw.filters.groupId : "",
    tagId: tags.some((t) => t.id === raw.filters.tagId) ? raw.filters.tagId : "",
  };
  const isFiltered = hasActiveFilters(filters);

  const results = filterDirectory(entries, filters);
  const page = paginate(results, raw.page);
  const photoUrls = await getPhotoUrls(page.items.map((p) => p.photoPath));
  const groupNames = new Map(groups.map((g) => [g.id, g.name]));
  const tagNames = new Map(tags.map((t) => [t.id, { name: t.name, archived: false }] as const));
  const pageHref = (n: number) => `/directory${directoryQuery(filters, n)}`;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">People</h1>
        <p className="text-sm text-muted-foreground">{event.name}</p>
      </div>

      {profile.visibility !== "everyone" && (
        <p role="status" className="flex items-start gap-2 rounded-md border bg-muted/50 px-3 py-2 text-sm">
          <EyeOff aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span>
            {profile.visibility === "hidden"
              ? "Your profile is hidden: other attendees do not see you here."
              : "Your profile is visible only to people you match with."}{" "}
            <Link href="/profile" className="font-medium underline underline-offset-4">
              Change who can see you
            </Link>
          </span>
        </p>
      )}

      <div className="lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start lg:gap-8">
        {/* 1440px: search and filters on the side. */}
        <aside aria-label="Filters" className="hidden lg:sticky lg:top-6 lg:block">
          <DirectoryFilterPanel filters={filters} companies={companies} groups={groups} tags={tags} active={isFiltered} />
        </aside>

        <div className="min-w-0 space-y-6">
          {/* 375px: search on top, the other filters in a sheet. */}
          <div className="space-y-3 lg:hidden">
            <DirectorySearchBar filters={filters} />
            <DirectoryFilterSheet count={activeFilterCount(filters)} active={isFiltered}>
              <CarriedFilters filters={filters} omit="filters" />
              <FilterFields idPrefix="dir-sheet" filters={filters} companies={companies} groups={groups} tags={tags} />
            </DirectoryFilterSheet>
          </div>

          {entries.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No one to show yet"
              description="People appear here once they have joined the event and made their profile visible. Check back soon, and complete your own profile so others can find you."
              action={
                <Button asChild>
                  <Link href="/profile">Complete your profile</Link>
                </Button>
              }
            />
          ) : results.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title="No one matches these filters"
              description="Try a different spelling or fewer filters, or start over."
              action={
                <Button asChild variant="outline">
                  <Link href="/directory">Clear filters</Link>
                </Button>
              }
            />
          ) : (
            <section aria-label="Results" className="space-y-4">
              <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
                {isFiltered
                  ? `${page.total} of ${entries.length} ${entries.length === 1 ? "person" : "people"} match`
                  : `${page.total} ${page.total === 1 ? "person" : "people"}`}
              </p>
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 min-[1700px]:grid-cols-3">
                {page.items.map((person) => (
                  <PersonCard
                    key={person.id}
                    id={person.id}
                    name={person.name}
                    jobTitle={person.jobTitle}
                    company={person.company}
                    groupName={person.groupId ? (groupNames.get(person.groupId) ?? null) : null}
                    photoUrl={person.photoPath ? (photoUrls.get(person.photoPath) ?? null) : null}
                    isSelf={person.id === attendeeId}
                    tags={
                      person.tagsByKind ? (
                        <TagChips selection={person.tagsByKind as TagSelection} tags={tagNames} emptyText={null} />
                      ) : null
                    }
                  />
                ))}
              </ul>

              {page.pageCount > 1 && (
                <nav aria-label="Pages" className="flex items-center justify-between gap-3">
                  {page.page > 1 ? (
                    <Button asChild variant="outline">
                      <Link href={pageHref(page.page - 1)} rel="prev">
                        Previous
                      </Link>
                    </Button>
                  ) : (
                    <span />
                  )}
                  <span className="text-sm text-muted-foreground">
                    Page {page.page} of {page.pageCount}
                  </span>
                  {page.page < page.pageCount ? (
                    <Button asChild variant="outline">
                      <Link href={pageHref(page.page + 1)} rel="next">
                        Next
                      </Link>
                    </Button>
                  ) : (
                    <span />
                  )}
                </nav>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
