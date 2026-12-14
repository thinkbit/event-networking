import { TagKindIcon } from "@/components/interests/tag-kind";
import { Badge } from "@/components/ui/badge";
import { TAG_KIND_LABELS, TAG_KINDS, type TagSelection } from "@/lib/domain/tags";
import { cn } from "@/lib/utils";

type TagChipsProps = {
  selection: TagSelection;
  /** Tag id -> name (and whether it is archived). Unknown ids are skipped. */
  tags: ReadonlyMap<string, { name: string; archived: boolean }>;
  /** Text when the person picked nothing. Null renders nothing. */
  emptyText?: string | null;
  className?: string;
};

/**
 * A person's interests, offers and looks-for as labelled rows of chips (own profile, directory
 * cards). The row label ("Interests", "Offers", "Looking for") is about whoever the card is about,
 * and the same icon sits on the label and on every chip, so the kind is never only a colour.
 */
export function TagChips({ selection, tags, emptyText = "No tags yet.", className }: TagChipsProps) {
  const rows = TAG_KINDS.map((kind) => ({
    kind,
    items: selection[kind].flatMap((id) => {
      const tag = tags.get(id);
      return tag ? [{ id, ...tag }] : [];
    }),
  })).filter((row) => row.items.length > 0);

  if (rows.length === 0) {
    return emptyText ? <p className={cn("text-sm text-muted-foreground", className)}>{emptyText}</p> : null;
  }

  return (
    <dl className={cn("space-y-2", className)}>
      {rows.map(({ kind, items }) => (
        <div key={kind} className="flex flex-wrap items-baseline gap-1.5">
          <dt className="mr-1 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <TagKindIcon kind={kind} className="self-center" />
            {TAG_KIND_LABELS[kind].group}:
          </dt>
          {items.map((tag) => (
            <dd key={tag.id}>
              <Badge variant={kind === "interest" ? "secondary" : "outline"} title={tag.archived ? "Archived tag" : undefined}>
                <TagKindIcon kind={kind} className="size-3" />
                {tag.name}
                {tag.archived && <span className="sr-only"> (archived)</span>}
              </Badge>
            </dd>
          ))}
        </div>
      ))}
    </dl>
  );
}
