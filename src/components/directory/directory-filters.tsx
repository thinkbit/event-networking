import Link from "next/link";
import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_SEARCH_LENGTH, TAG_KIND_VALUES, type DirectoryFilters } from "@/lib/domain/directory";
import { TAG_KIND_LABELS } from "@/lib/domain/tags";
import type { EventGroup, EventTag } from "@/lib/attendee/directory";

const SELECT_CLASS =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

export type DirectoryFilterOptions = {
  filters: DirectoryFilters;
  companies: string[];
  groups: EventGroup[];
  tags: EventTag[];
};

/** The search box. It is its own piece so the phone layout can show it above the "Filters" button. */
export function SearchField({ id, defaultValue }: { id: string; defaultValue: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Search by name, company or title</Label>
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
        <Input
          id={id}
          name="q"
          type="search"
          defaultValue={defaultValue}
          maxLength={MAX_SEARCH_LENGTH}
          autoComplete="off"
          className="pl-9"
        />
      </div>
    </div>
  );
}

/**
 * Company, group, tag and "tag as" selects. `idPrefix` keeps the ids unique because the same
 * fields are rendered in the side panel (wide screens) and in the sheet (phones).
 */
export function FilterFields({ idPrefix, filters, companies, groups, tags }: DirectoryFilterOptions & { idPrefix: string }) {
  const categories = [...new Set(tags.map((t) => t.categoryName))];
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-company`}>Company</Label>
        <select id={`${idPrefix}-company`} name="company" defaultValue={filters.company} className={SELECT_CLASS}>
          <option value="">All companies</option>
          {companies.map((company) => (
            <option key={company} value={company}>
              {company}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-group`}>Group</Label>
        <select id={`${idPrefix}-group`} name="group" defaultValue={filters.groupId} className={SELECT_CLASS}>
          <option value="">All groups</option>
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-tag`}>Tag</Label>
        <select id={`${idPrefix}-tag`} name="tag" defaultValue={filters.tagId} className={SELECT_CLASS}>
          <option value="">All tags</option>
          {categories.map((category) => (
            <optgroup key={category} label={category || "Other"}>
              {tags
                .filter((t) => t.categoryName === category)
                .map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-kind`}>Tag as</Label>
        <select id={`${idPrefix}-kind`} name="kind" defaultValue={filters.kind} className={SELECT_CLASS}>
          <option value="">Interest, offer or looking for</option>
          {TAG_KIND_VALUES.map((k) => (
            <option key={k} value={k}>
              {TAG_KIND_LABELS[k].title}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/** Hidden inputs that carry the current filters through a form that only edits some of them. */
export function CarriedFilters({ filters, omit }: { filters: DirectoryFilters; omit: "search" | "filters" }) {
  return (
    <>
      {omit !== "search" && <input type="hidden" name="q" value={filters.q} />}
      {omit !== "filters" && (
        <>
          <input type="hidden" name="company" value={filters.company} />
          <input type="hidden" name="group" value={filters.groupId} />
          <input type="hidden" name="tag" value={filters.tagId} />
          <input type="hidden" name="kind" value={filters.kind} />
        </>
      )}
    </>
  );
}

type SidePanelProps = DirectoryFilterOptions & { active: boolean };

/** Wide screens: search and every filter in a column beside the results. A plain GET form (shareable URL). */
export function DirectoryFilterPanel({ active, ...options }: SidePanelProps) {
  return (
    <form method="get" action="/directory" role="search" aria-label="Search the directory" className="space-y-4">
      <SearchField id="dir-side-q" defaultValue={options.filters.q} />
      <FilterFields idPrefix="dir-side" {...options} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit">Search</Button>
        {active && (
          <Button asChild variant="ghost">
            <Link href="/directory">Clear filters</Link>
          </Button>
        )}
      </div>
    </form>
  );
}

/** Phones: the search box and its button; the filters live in the sheet next to it. */
export function DirectorySearchBar({ filters }: { filters: DirectoryFilters }) {
  return (
    <form method="get" action="/directory" role="search" aria-label="Search the directory" className="space-y-3">
      <CarriedFilters filters={filters} omit="search" />
      <SearchField id="dir-bar-q" defaultValue={filters.q} />
      <Button type="submit" className="w-full">
        Search
      </Button>
    </form>
  );
}
