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

type DirectoryFiltersFormProps = {
  filters: DirectoryFilters;
  companies: string[];
  groups: EventGroup[];
  tags: EventTag[];
  active: boolean;
};

/** Search and filters as a plain GET form: works without JavaScript and keeps the URL shareable. */
export function DirectoryFiltersForm({ filters, companies, groups, tags, active }: DirectoryFiltersFormProps) {
  const categories = [...new Set(tags.map((t) => t.categoryName))];
  return (
    <form method="get" action="/directory" role="search" aria-label="Search the directory" className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="dir-q">Search by name, company or title</Label>
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
          <Input
            id="dir-q"
            name="q"
            type="search"
            defaultValue={filters.q}
            maxLength={MAX_SEARCH_LENGTH}
            autoComplete="off"
            className="pl-9"
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="dir-company">Company</Label>
          <select id="dir-company" name="company" defaultValue={filters.company} className={SELECT_CLASS}>
            <option value="">All companies</option>
            {companies.map((company) => (
              <option key={company} value={company}>
                {company}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dir-group">Group</Label>
          <select id="dir-group" name="group" defaultValue={filters.groupId} className={SELECT_CLASS}>
            <option value="">All groups</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dir-tag">Tag</Label>
          <select id="dir-tag" name="tag" defaultValue={filters.tagId} className={SELECT_CLASS}>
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
      </div>

      <div className="space-y-1.5 sm:max-w-xs">
        <Label htmlFor="dir-kind">Tag as</Label>
        <select id="dir-kind" name="kind" defaultValue={filters.kind} className={SELECT_CLASS}>
          <option value="">Interest, offer or looking for</option>
          {TAG_KIND_VALUES.map((k) => (
            <option key={k} value={k}>
              {TAG_KIND_LABELS[k].title}
            </option>
          ))}
        </select>
      </div>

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
