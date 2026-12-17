"use client";

import { ArrowDown, ArrowUp, Trash2, UsersRound } from "lucide-react";
import { toast } from "sonner";

import { createGroup, deleteGroup, moveGroup, renameGroup } from "@/app/(app)/organize/interests/groups/actions";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { AddNameForm, EditableName, useAction } from "@/components/interests/tag-manager";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ACTIONS } from "@/config/copy";
import { groupReach, SUGGESTED_GROUPS, type GroupSummary } from "@/lib/domain/groups";
import type { GroupRule } from "@/lib/domain/matching";

type GroupManagerProps = {
  eventId: string;
  groups: GroupSummary[];
  rules: GroupRule[];
  /** Members per group id (invited and joined). */
  memberCounts: Record<string, number>;
  /** Owners and admins change groups; staff see the list only (bug #90). The database enforces it. */
  canEdit: boolean;
};

/** Create, rename, reorder and delete an event's attendee groups (NET-03-2). Read-only for staff. */
export function GroupManager({ eventId, groups, rules, memberCounts, canEdit }: GroupManagerProps) {
  const { pending, run } = useAction();

  function addSuggested() {
    run(async () => {
      for (const name of SUGGESTED_GROUPS) {
        const result = await createGroup({ eventId, name });
        if (!result.ok) return result;
      }
      return { ok: true, message: `Added ${SUGGESTED_GROUPS.join(", ")}.` };
    });
  }

  return (
    <div className="space-y-4">
      {groups.length === 0 ? (
        <EmptyState
          icon={UsersRound}
          headingLevel="h3"
          title="No groups yet"
          description={
            canEdit
              ? "Groups say what role someone has at the event, for example buyer, seller, sponsor or speaker. Each attendee is in one group, and the rules below say which groups may request meetings with which."
              : "Groups say what role someone has at the event, for example buyer or seller. An owner or admin of the organization adds them."
          }
          action={
            canEdit ? (
              <Button type="button" variant="outline" disabled={pending} onClick={addSuggested}>
                {pending ? ACTIONS.adding : `Add ${SUGGESTED_GROUPS.join(", ")}`}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="divide-y rounded-md border" aria-label="Attendee groups">
          {groups.map((group, index) => (
            <GroupRow
              key={group.id}
              group={group}
              members={memberCounts[group.id] ?? 0}
              reach={groupReach(group.id, groups, rules)}
              hasRules={rules.length > 0}
              isFirst={index === 0}
              isLast={index === groups.length - 1}
              canEdit={canEdit}
            />
          ))}
        </ul>
      )}
      {canEdit && (
        <AddNameForm
          id="new-group"
          label="New group"
          placeholder="e.g. Buyer, Exhibitor, Media"
          submitLabel="Add group"
          onSubmit={(name) => createGroup({ eventId, name })}
        />
      )}
    </div>
  );
}

function names(groups: GroupSummary[]): string {
  return groups.length === 0 ? "nobody" : groups.map((g) => g.name).join(", ");
}

function GroupRow({
  group,
  members,
  reach,
  hasRules,
  isFirst,
  isLast,
  canEdit,
}: {
  group: GroupSummary;
  members: number;
  reach: ReturnType<typeof groupReach>;
  hasRules: boolean;
  isFirst: boolean;
  isLast: boolean;
  canEdit: boolean;
}) {
  const { pending, run } = useAction();
  const people = `${members} ${members === 1 ? "person" : "people"}`;

  return (
    <li className="flex flex-wrap items-start gap-2 px-3 py-2">
      <div className="min-w-0 flex-1 space-y-1">
        {canEdit ? (
          <EditableName
            name={group.name}
            label={`Group name for ${group.name}`}
            onSave={(name) => renameGroup({ id: group.id, name })}
            suffix={<Badge variant="outline">{people}</Badge>}
          />
        ) : (
          <p className="flex min-h-9 flex-wrap items-center gap-2">
            <span className="font-medium break-words">{group.name}</span>
            <Badge variant="outline">{people}</Badge>
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          {hasRules
            ? `Can request: ${names(reach.canRequest)}. Can be requested by: ${names(reach.canBeRequestedBy)}.`
            : "No rules yet, so this group can meet everyone."}
        </p>
      </div>
      {canEdit && (
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Move ${group.name} up`}
            disabled={isFirst || pending}
            onClick={() => run(() => moveGroup({ id: group.id, direction: "up" }))}
          >
            <ArrowUp aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Move ${group.name} down`}
            disabled={isLast || pending}
            onClick={() => run(() => moveGroup({ id: group.id, direction: "down" }))}
          >
            <ArrowDown aria-hidden="true" />
          </Button>
          {members > 0 ? (
            // A group with people cannot be deleted (the database refuses it too, NW019): say why
            // instead of offering a confirmation that could only fail.
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Delete ${group.name}`}
              onClick={() =>
                toast.error(
                  `${group.name} still has ${people}. Move them to another group (or No group) under "Assign attendees", then delete it.`,
                )
              }
            >
              <Trash2 aria-hidden="true" />
            </Button>
          ) : (
            <ConfirmDialog
              trigger={
                <Button variant="ghost" size="icon-sm" aria-label={`Delete ${group.name}`} disabled={pending}>
                  <Trash2 aria-hidden="true" />
                </Button>
              }
              title={`Delete ${group.name}?`}
              description={
                <>
                  Every rule for {group.name} is removed. Existing requests and meetings stay. This cannot be undone.
                </>
              }
              confirmLabel={ACTIONS.delete}
              pendingLabel={ACTIONS.deleting}
              pending={pending}
              onConfirm={() => run(() => deleteGroup({ id: group.id }))}
            />
          )}
        </div>
      )}
    </li>
  );
}
