import { TagKindIcon } from "@/components/interests/tag-kind";
import { Badge } from "@/components/ui/badge";
import { TAG_KIND_LABELS } from "@/lib/domain/tags";
import type { TagKind } from "@/lib/supabase/types";

/** One kind of a person's tags (interests, offers or looking for), titled in the shared words; renders nothing when there are none. */
export function TagList({ kind, names }: { kind: TagKind; names: string[] }) {
  if (names.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <h2 className="flex items-center gap-1.5 text-sm font-medium">
        <TagKindIcon kind={kind} className="size-4" />
        {TAG_KIND_LABELS[kind].group}
      </h2>
      <ul className="flex flex-wrap gap-1.5" aria-label={TAG_KIND_LABELS[kind].group}>
        {names.map((name) => (
          <li key={name}>
            <Badge variant="secondary">{name}</Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}
