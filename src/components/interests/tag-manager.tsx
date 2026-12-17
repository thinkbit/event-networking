"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Pencil, Plus, Tags } from "lucide-react";
import { toast } from "sonner";

import {
  createCategory,
  createTag,
  moveCategory,
  moveTag,
  renameCategory,
  renameTag,
  setTagArchived,
  type ActionResult,
} from "@/app/(app)/organize/interests/actions";
import { EmptyState } from "@/components/empty-state";
import { Field } from "@/components/forms/form";
import { ACTIONS } from "@/config/copy";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { TAG_NAME_MAX } from "@/lib/domain/tags";
import type { CategoryView, TagView } from "@/lib/interests/tags";

/** Runs a server action and reports its result as a toast. Returns true on success. */
export function useAction() {
  const [pending, startTransition] = useTransition();
  function run(action: () => Promise<ActionResult>, onSuccess?: () => void) {
    startTransition(async () => {
      try {
        const result = await action();
        if (result.ok) {
          if (result.message) toast.success(result.message);
          onSuccess?.();
        } else {
          toast.error(result.message);
        }
      } catch {
        toast.error("Something went wrong. Please try again.");
      }
    });
  }
  return { pending, run };
}

type TagManagerProps = { eventId: string; categories: CategoryView[] };

export function TagManager({ eventId, categories }: TagManagerProps) {
  return (
    <div className="space-y-6">
      <AddNameForm
        id="new-category"
        label="New category"
        placeholder="e.g. Industry, Topic"
        submitLabel="Add category"
        onSubmit={(name) => createCategory({ eventId, name })}
      />

      {categories.length === 0 ? (
        <EmptyState
          icon={Tags}
          title="No tag categories yet"
          description="Add a category such as Industry or Topic, then add tags inside it. Attendees pick tags as interests, offers or things they look for."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {categories.map((category, index) => (
            <CategoryCard
              key={category.id}
              eventId={eventId}
              category={category}
              isFirst={index === 0}
              isLast={index === categories.length - 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function CategoryCard({
  eventId,
  category,
  isFirst,
  isLast,
}: {
  eventId: string;
  category: CategoryView;
  isFirst: boolean;
  isLast: boolean;
}) {
  const { pending, run } = useAction();
  const active = category.tags.filter((t) => !t.archived).length;
  const archived = category.tags.length - active;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <EditableName
            name={category.name}
            label={`Category name for ${category.name}`}
            onSave={(name) => renameCategory({ id: category.id, name })}
          />
        </CardTitle>
        <CardDescription>
          {active} active {active === 1 ? "tag" : "tags"}
          {archived > 0 ? ` · ${archived} archived` : ""}
        </CardDescription>
        <CardAction className="flex gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Move ${category.name} up`}
            disabled={isFirst || pending}
            onClick={() => run(() => moveCategory({ id: category.id, direction: "up" }))}
          >
            <ArrowUp aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Move ${category.name} down`}
            disabled={isLast || pending}
            onClick={() => run(() => moveCategory({ id: category.id, direction: "down" }))}
          >
            <ArrowDown aria-hidden="true" />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        {category.tags.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tags in this category yet.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {category.tags.map((tag, index) => (
              <TagRow
                key={tag.id}
                tag={tag}
                isFirst={index === 0}
                isLast={index === category.tags.length - 1}
              />
            ))}
          </ul>
        )}
        <AddNameForm
          id={`new-tag-${category.id}`}
          label={`New tag in ${category.name}`}
          placeholder="e.g. Fintech"
          submitLabel="Add tag"
          onSubmit={(name) => createTag({ eventId, categoryId: category.id, name })}
        />
      </CardContent>
    </Card>
  );
}

function TagRow({ tag, isFirst, isLast }: { tag: TagView; isFirst: boolean; isLast: boolean }) {
  const { pending, run } = useAction();
  return (
    <li className="flex flex-wrap items-center gap-2 px-3 py-2">
      <div className="min-w-0 flex-1">
        <EditableName
          name={tag.name}
          label={`Tag name for ${tag.name}`}
          onSave={(name) => renameTag({ id: tag.id, name })}
          suffix={tag.archived ? <Badge variant="secondary">Archived</Badge> : null}
          muted={tag.archived}
        />
      </div>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Move ${tag.name} up`}
          disabled={isFirst || pending}
          onClick={() => run(() => moveTag({ id: tag.id, direction: "up" }))}
        >
          <ArrowUp aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Move ${tag.name} down`}
          disabled={isLast || pending}
          onClick={() => run(() => moveTag({ id: tag.id, direction: "down" }))}
        >
          <ArrowDown aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={tag.archived ? `Restore ${tag.name}` : `Archive ${tag.name}`}
          title={tag.archived ? "Restore" : "Archive (stays on existing profiles, cannot be picked again)"}
          disabled={pending}
          onClick={() => run(() => setTagArchived({ id: tag.id, archived: !tag.archived }))}
        >
          {tag.archived ? <ArchiveRestore aria-hidden="true" /> : <Archive aria-hidden="true" />}
        </Button>
      </div>
    </li>
  );
}

export function EditableName({
  name,
  label,
  onSave,
  suffix,
  muted = false,
}: {
  name: string;
  label: string;
  onSave: (name: string) => Promise<ActionResult>;
  suffix?: React.ReactNode;
  muted?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const { pending, run } = useAction();
  const renameButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);

  // Leaving the edit field (Save, Cancel or Escape) would drop keyboard focus on the page: put it back on Rename.
  useEffect(() => {
    if (wasEditing.current && !editing) renameButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  if (!editing) {
    return (
      <span className="inline-flex max-w-full items-center gap-2">
        <span className={muted ? "truncate text-muted-foreground line-through" : "truncate"} title={name}>
          {name}
        </span>
        {suffix}
        <Button
          ref={renameButton}
          variant="ghost"
          size="icon-sm"
          aria-label={`Rename ${name}`}
          onClick={() => {
            setValue(name);
            setEditing(true);
          }}
        >
          <Pencil aria-hidden="true" />
        </Button>
      </span>
    );
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => onSave(value), () => setEditing(false));
      }}
    >
      <Input
        aria-label={label}
        value={value}
        maxLength={TAG_NAME_MAX}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setEditing(false);
        }}
        autoFocus
        className="h-8 w-48 font-normal"
      />
      <Button type="submit" size="sm" disabled={pending}>
        {ACTIONS.save}
      </Button>
      <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>
        {ACTIONS.cancel}
      </Button>
    </form>
  );
}

export function AddNameForm({
  id,
  label,
  placeholder,
  submitLabel,
  onSubmit,
}: {
  id: string;
  label: string;
  placeholder: string;
  submitLabel: string;
  onSubmit: (name: string) => Promise<ActionResult>;
}) {
  const [value, setValue] = useState("");
  const { pending, run } = useAction();
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => onSubmit(value), () => setValue(""));
      }}
    >
      <Field id={id} label={label} className="min-w-0 flex-1">
        <Input value={value} placeholder={placeholder} maxLength={TAG_NAME_MAX} required onChange={(e) => setValue(e.target.value)} />
      </Field>
      <Button type="submit" variant="secondary" disabled={pending || value.trim() === ""}>
        <Plus aria-hidden="true" />
        {submitLabel}
      </Button>
    </form>
  );
}
