import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { TAG_KIND_LABELS, TAG_KINDS } from "@/lib/domain/tags";
import type { CategoryView } from "@/lib/interests/tags";
import type { TagKind } from "@/lib/supabase/types";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:w-56";

type DirectoryTagFilterProps = {
  categories: CategoryView[];
  tagId: string | null;
  kind: TagKind | null;
};

/** GET form for /directory: ?tag=<id>&kind=interest|offer|seek. Works without JavaScript. */
export function DirectoryTagFilter({ categories, tagId, kind }: DirectoryTagFilterProps) {
  return (
    <form action="/directory" method="get" className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
      <div className="grid gap-1.5">
        <Label htmlFor="directory-tag">Tag</Label>
        <select id="directory-tag" name="tag" defaultValue={tagId ?? ""} className={selectClass}>
          <option value="">Any tag</option>
          {categories
            .filter((c) => c.tags.length > 0)
            .map((c) => (
              <optgroup key={c.id} label={c.name}>
                {c.tags.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.archived ? " (archived)" : ""}
                  </option>
                ))}
              </optgroup>
            ))}
        </select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="directory-kind">As</Label>
        <select id="directory-kind" name="kind" defaultValue={kind ?? ""} className={selectClass}>
          <option value="">Interest, offer or looking for</option>
          {TAG_KINDS.map((k) => (
            <option key={k} value={k}>
              {TAG_KIND_LABELS[k].title}
            </option>
          ))}
        </select>
      </div>
      <div className="flex gap-2">
        <Button type="submit">Filter</Button>
        {(tagId || kind) && (
          <Button asChild variant="ghost">
            <Link href="/directory">Clear</Link>
          </Button>
        )}
      </div>
    </form>
  );
}
