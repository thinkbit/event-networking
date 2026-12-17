"use client";

import { useMemo, useState, useTransition } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";

import { saveMyTags } from "@/app/(app)/profile/tag-actions";
import { TagKindIcon } from "@/components/interests/tag-kind";
import { Button } from "@/components/ui/button";
import { ACTIONS } from "@/config/copy";
import {
  conflictingKind,
  diffSelection,
  hasTag,
  MAX_TAGS_PER_KIND,
  TAG_KIND_LABELS,
  TAG_KINDS,
  tagPickMessage,
  toggleTag,
  type TagSelection,
} from "@/lib/domain/tags";
import type { CategoryView } from "@/lib/interests/tags";
import type { TagKind } from "@/lib/supabase/types";
import { cn } from "@/lib/utils";

type TagPickerProps = {
  eventId: string;
  categories: CategoryView[];
  initial: TagSelection;
};

/** Accessible name of a tag button: the tag, its kind, and why it cannot be picked when that is so. */
function tagLabel(name: string, kind: TagKind, state: { archived: boolean; blockedBy: TagKind | null }): string {
  const parts = [`${name}, ${TAG_KIND_LABELS[kind].noun}`];
  if (state.archived) parts.push("archived");
  if (state.blockedBy) parts.push(`already in ${TAG_KIND_LABELS[state.blockedBy].title}`);
  return parts.length === 1 ? parts[0] : `${parts[0]} (${parts.slice(1).join(", ")})`;
}

/**
 * Lets an attendee pick tags as interests, offers and things they look for. The same rules as
 * the server (lib/domain/tags) run on every click, so problems show at once; the server action and
 * the database check them again on save.
 */
export function TagPicker({ eventId, categories, initial }: TagPickerProps) {
  const [selection, setSelection] = useState<TagSelection>(initial);
  const [saved, setSaved] = useState<TagSelection>(initial);
  const [notice, setNotice] = useState<{ kind: TagKind; text: string } | null>(null);
  // Said by a polite live region after every click, so a screen reader hears what changed and how many are left.
  const [announcement, setAnnouncement] = useState("");
  const [pending, startTransition] = useTransition();

  const tagsById = useMemo(
    () => new Map(categories.flatMap((c) => c.tags.map((t) => [t.id, t] as const))),
    [categories],
  );
  const changes = diffSelection(saved, selection);
  const dirty = changes.added.length + changes.removed.length > 0;

  function toggle(kind: TagKind, tagId: string) {
    const tag = tagsById.get(tagId);
    if (!tag) return;
    const result = toggleTag(selection, kind, tag);
    if (result.problem) {
      setNotice({ kind, text: tagPickMessage(result.problem, tag.name) });
      return;
    }
    setNotice(null);
    setSelection(result.selection);
    const added = !hasTag(selection, kind, tagId);
    setAnnouncement(
      `${tag.name} ${added ? "added to" : "removed from"} ${TAG_KIND_LABELS[kind].list}. ${result.selection[kind].length} of ${MAX_TAGS_PER_KIND} picked.`,
    );
  }

  function save() {
    startTransition(async () => {
      try {
        const result = await saveMyTags({ eventId, ...selection });
        if (result.ok) {
          setSaved(selection);
          setNotice(null);
          setAnnouncement("");
          toast.success(result.message);
        } else {
          toast.error(result.message);
        }
      } catch {
        toast.error("Something went wrong. Please try again.");
      }
    });
  }

  if (categories.every((c) => c.tags.length === 0)) {
    return <p className="text-sm text-muted-foreground">The organizer has not added any tags to this event yet.</p>;
  }

  return (
    <div className="space-y-6">
      {TAG_KINDS.map((kind) => {
        const count = selection[kind].length;
        const headingId = `tag-kind-${kind}`;
        return (
          <section key={kind} aria-labelledby={headingId} className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 id={headingId} className="flex items-center gap-2 font-medium">
                  <TagKindIcon kind={kind} className="size-4" />
                  {TAG_KIND_LABELS[kind].title}
                </h3>
                <p className="text-sm text-muted-foreground">{TAG_KIND_LABELS[kind].description}</p>
              </div>
              <span
                className={cn(
                  "text-xs tabular-nums",
                  count >= MAX_TAGS_PER_KIND ? "font-medium text-foreground" : "text-muted-foreground",
                )}
              >
                <span aria-hidden="true">
                  {count}/{MAX_TAGS_PER_KIND} picked
                </span>
                <span className="sr-only">
                  {count} of {MAX_TAGS_PER_KIND} picked
                </span>
              </span>
            </div>

            {categories.map((category) => {
              // Archived tags show only where they are already picked, so they can be removed.
              const visible = category.tags.filter((t) => !t.archived || hasTag(selection, kind, t.id));
              if (visible.length === 0) return null;
              return (
                <div key={category.id} className="space-y-1.5">
                  <p className="text-xs font-medium text-muted-foreground">{category.name}</p>
                  <ul className="flex flex-wrap gap-2" aria-label={`${category.name}, ${TAG_KIND_LABELS[kind].group.toLowerCase()}`}>
                    {visible.map((tag) => {
                      const selected = hasTag(selection, kind, tag.id);
                      const other = conflictingKind(kind);
                      const blocked = !selected && other !== null && hasTag(selection, other, tag.id);
                      return (
                        <li key={tag.id}>
                          <button
                            type="button"
                            aria-pressed={selected}
                            // The name carries the kind ("Payments, offer"), so every tag is announced with it.
                            aria-label={tagLabel(tag.name, kind, {
                              archived: tag.archived,
                              blockedBy: blocked ? other : null,
                            })}
                            aria-describedby={blocked ? `${headingId}-notice` : undefined}
                            onClick={() => toggle(kind, tag.id)}
                            className={cn(
                              "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:min-h-9",
                              selected
                                ? "border-primary bg-primary text-primary-foreground"
                                : "bg-background hover:bg-accent hover:text-accent-foreground",
                              blocked && "border-dashed text-muted-foreground",
                              tag.archived && "line-through",
                            )}
                          >
                            {selected ? (
                              <Check aria-hidden="true" className="size-3.5 shrink-0" />
                            ) : (
                              <TagKindIcon kind={kind} />
                            )}
                            <span className="break-words text-left">{tag.name}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}

            <p id={`${headingId}-notice`} role="status" aria-live="polite" className="min-h-5 text-sm text-destructive">
              {notice?.kind === kind ? notice.text : ""}
            </p>
          </section>
        );
      })}

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={save} disabled={!dirty || pending} className="h-11 sm:h-9">
          {pending ? ACTIONS.saving : "Save tags"}
        </Button>
        <span role="status" aria-live="polite" className="text-sm text-muted-foreground">
          {dirty ? "You have unsaved changes." : ""}
        </span>
      </div>
    </div>
  );
}
