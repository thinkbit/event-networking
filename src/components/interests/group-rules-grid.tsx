"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { setGroupRule } from "@/app/(app)/organize/interests/groups/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ACTIONS } from "@/config/copy";
import { buildRuleGrid, isLastRule, ruleKey, type GroupSummary } from "@/lib/domain/groups";
import type { GroupRule } from "@/lib/domain/matching";
import { cn } from "@/lib/utils";

type GroupRulesGridProps = {
  eventId: string;
  groups: GroupSummary[];
  rules: GroupRule[];
  /** Owners and admins change rules; staff see the grid with disabled boxes (bug #90). The database enforces it. */
  canEdit: boolean;
};

type Change = { from: GroupSummary; to: GroupSummary; allowed: boolean };

/**
 * The grid of who may request meetings with whom (NET-03-2). Rows are the group that SENDS the
 * request, columns the group that RECEIVES it; each box is one directional rule. A box saves as soon
 * as it is ticked or unticked, and shows its new state at once (it goes back if the save fails).
 * Without `canEdit` the boxes are disabled: the same grid, read-only.
 */
export function GroupRulesGrid({ eventId, groups, rules, canEdit }: GroupRulesGridProps) {
  const [pending, startTransition] = useTransition();
  // Boxes changed in this visit, until the server's fresh rules arrive.
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [confirmLast, setConfirmLast] = useState<Change | null>(null);

  const effective: GroupRule[] = [
    ...rules.filter((r) => overrides[ruleKey(r.fromGroupId, r.toGroupId)] !== false),
    ...Object.entries(overrides)
      .filter(([key, on]) => on && !rules.some((r) => ruleKey(r.fromGroupId, r.toGroupId) === key))
      .map(([key]) => {
        const [fromGroupId, toGroupId] = key.split(">");
        return { fromGroupId, toGroupId };
      }),
  ];
  const grid = buildRuleGrid(groups, effective);

  function save(change: Change) {
    const key = ruleKey(change.from.id, change.to.id);
    setOverrides((prev) => ({ ...prev, [key]: change.allowed }));
    startTransition(async () => {
      try {
        const result = await setGroupRule({
          eventId,
          fromGroupId: change.from.id,
          toGroupId: change.to.id,
          allowed: change.allowed,
        });
        if (result.ok) {
          toast.success(
            change.allowed
              ? `${change.from.name} may now request meetings with ${change.to.name}.`
              : `${change.from.name} can no longer request meetings with ${change.to.name}. Pending requests stay.`,
          );
        } else {
          toast.error(result.message);
          setOverrides((prev) => ({ ...prev, [key]: !change.allowed }));
        }
      } catch {
        toast.error("Something went wrong. Please try again.");
        setOverrides((prev) => ({ ...prev, [key]: !change.allowed }));
      }
    });
  }

  function toggle(change: Change) {
    if (!canEdit) return;
    if (!change.allowed && isLastRule(effective, change.from.id, change.to.id)) {
      setConfirmLast(change);
      return;
    }
    save(change);
  }

  return (
    <>
      {/* Phones: one card per sending group with a big tick row per receiving group. Nothing scrolls sideways. */}
      <ul className="space-y-3 sm:hidden" aria-label="Which group may request meetings with which, group by group">
        {grid.map((row) => (
          <li key={row.from.id}>
            <fieldset className="rounded-xl border bg-card px-3 pb-2 pt-1" aria-busy={pending || undefined}>
              <legend className="px-1 text-sm font-medium">{row.from.name} may request meetings with</legend>
              <div className="divide-y">
                {row.cells.map((cell) => {
                  const label = `${row.from.name} may request meetings with ${cell.to.name}`;
                  return (
                    <label
                      key={cell.to.id}
                      className={cn(
                        "flex min-h-11 items-center gap-3 py-1 has-[:focus-visible]:rounded-md has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
                        canEdit ? "cursor-pointer" : "cursor-not-allowed",
                      )}
                    >
                      <input
                        type="checkbox"
                        className={cn("size-5 shrink-0 accent-primary", canEdit ? "cursor-pointer" : "cursor-not-allowed")}
                        aria-label={label}
                        disabled={!canEdit}
                        checked={cell.allowed}
                        onChange={(e) => toggle({ from: row.from, to: cell.to, allowed: e.target.checked })}
                      />
                      <span className="text-sm break-words">{cell.to.name}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </li>
        ))}
      </ul>

      {/* Wider screens: the grid, rows send and columns receive. */}
      <div className="hidden sm:block">
        <Table
          label="Which group may request meetings with which"
          minWidth={128 + groups.length * 96}
          aria-busy={pending || undefined}
        >
          <TableHeader>
            <TableRow>
              <TableHead className="w-40">
                <span className="sr-only">Requests from</span>
                <span aria-hidden="true">From ↓ · To →</span>
              </TableHead>
              {groups.map((g) => (
                <TableHead key={g.id} className="text-center">
                  {g.name}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {grid.map((row) => (
              <TableRow key={row.from.id}>
                <th scope="row" className="px-4 py-3 text-left font-medium">
                  {row.from.name}
                </th>
                {row.cells.map((cell) => {
                  const label = `${row.from.name} may request meetings with ${cell.to.name}`;
                  return (
                    <TableCell key={cell.to.id} className="py-1 text-center">
                      <label
                        className={cn(
                          "mx-auto flex size-10 items-center justify-center rounded-md has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
                          canEdit ? "cursor-pointer" : "cursor-not-allowed",
                        )}
                      >
                        <input
                          type="checkbox"
                          className={cn("size-5 accent-primary", canEdit ? "cursor-pointer" : "cursor-not-allowed")}
                          aria-label={label}
                          title={label}
                          disabled={!canEdit}
                          checked={cell.allowed}
                          onChange={(e) => toggle({ from: row.from, to: cell.to, allowed: e.target.checked })}
                        />
                      </label>
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={confirmLast !== null} onOpenChange={(open) => !open && setConfirmLast(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove the last rule?</DialogTitle>
            <DialogDescription>
              Without any rules, everyone in the event may request a meeting with everyone, whatever their group.
              Pending requests stay.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {ACTIONS.cancel}
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (confirmLast) save(confirmLast);
                setConfirmLast(null);
              }}
            >
              {ACTIONS.remove}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
