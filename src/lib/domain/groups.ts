/**
 * Attendee groups and group rules (NET-03-2). Pure functions, no I/O.
 *
 * A rule is directional: "from" may request meetings with "to". The database has the same rule in
 * `networking._group_pair_allowed` (and `isGroupPairAllowed` in ./matching): an event without rules
 * lets every pair meet; once it has a rule, only listed pairs may, and people without a group can
 * neither request nor be requested.
 */

import { z } from "zod";

import { normalizeText, paginate, type Page } from "./directory";
import { isGroupPairAllowed, type GroupRule } from "./matching";
import { normalizeTagName } from "./tags";

export const GROUP_NAME_MAX = 100;

/** Same normalization as the database trigger `attendee_groups_normalize`. */
export const normalizeGroupName = normalizeTagName;

/** Groups the organizers usually start with; shown as a hint, never created automatically. */
export const SUGGESTED_GROUPS = ["Buyer", "Seller", "Sponsor", "Speaker"] as const;

export type GroupSummary = { id: string; name: string };

export type RuleCell = { to: GroupSummary; allowed: boolean };
export type RuleGridRow = { from: GroupSummary; cells: RuleCell[] };

/** Rows = the group that sends the request, columns = the group that receives it. */
export function buildRuleGrid(groups: readonly GroupSummary[], rules: readonly GroupRule[]): RuleGridRow[] {
  const listed = new Set(rules.map((r) => ruleKey(r.fromGroupId, r.toGroupId)));
  return groups.map((from) => ({
    from,
    cells: groups.map((to) => ({ to, allowed: listed.has(ruleKey(from.id, to.id)) })),
  }));
}

export function ruleKey(fromGroupId: string, toGroupId: string): string {
  return `${fromGroupId}>${toGroupId}`;
}

/** Only rules whose two groups still exist (a deleted group takes its rules with it). */
export function liveRules(groups: readonly GroupSummary[], rules: readonly GroupRule[]): GroupRule[] {
  const ids = new Set(groups.map((g) => g.id));
  return rules.filter((r) => ids.has(r.fromGroupId) && ids.has(r.toGroupId));
}

/**
 * The rules in words, both directions folded together: "Buyer ↔ Seller", "Sponsor → Buyer",
 * "Speaker ↔ Speaker" (same group). In the order of `groups`.
 */
export function describeRules(groups: readonly GroupSummary[], rules: readonly GroupRule[]): string[] {
  const listed = new Set(rules.map((r) => ruleKey(r.fromGroupId, r.toGroupId)));
  const lines: string[] = [];
  groups.forEach((a, i) => {
    groups.slice(i).forEach((b) => {
      const ab = listed.has(ruleKey(a.id, b.id));
      const ba = listed.has(ruleKey(b.id, a.id));
      if (a.id === b.id) {
        if (ab) lines.push(`${a.name} ↔ ${a.name}`);
      } else if (ab && ba) {
        lines.push(`${a.name} ↔ ${b.name}`);
      } else if (ab) {
        lines.push(`${a.name} → ${b.name}`);
      } else if (ba) {
        lines.push(`${b.name} → ${a.name}`);
      }
    });
  });
  return lines;
}

/**
 * What the rules mean for this event right now, for the notice above the grid.
 * - `open`: no rules, so everyone may request everyone (groups only label people).
 * - `restricted`: only ticked pairs; `ungrouped` people can neither request nor be requested.
 */
export type RuleStatus = { mode: "open" } | { mode: "restricted"; ruleCount: number; ungrouped: number };

export function ruleStatus(rules: readonly GroupRule[], attendees: readonly { groupId: string | null }[]): RuleStatus {
  if (rules.length === 0) return { mode: "open" };
  return { mode: "restricted", ruleCount: rules.length, ungrouped: attendees.filter((a) => !a.groupId).length };
}

/** True when switching this one cell off removes the event's last rule (everyone may then meet). */
export function isLastRule(rules: readonly GroupRule[], fromGroupId: string, toGroupId: string): boolean {
  return rules.length === 1 && rules[0].fromGroupId === fromGroupId && rules[0].toGroupId === toGroupId;
}

/** The groups of `groupId` that may request it, and that it may request (for the group cards). */
export function groupReach(groupId: string, groups: readonly GroupSummary[], rules: readonly GroupRule[]) {
  return {
    canRequest: groups.filter((g) => isGroupPairAllowed(groupId, g.id, rules)),
    canBeRequestedBy: groups.filter((g) => isGroupPairAllowed(g.id, groupId, rules)),
  };
}

// ---------------------------------------------------------------------------------------------
// Assigning attendees
// ---------------------------------------------------------------------------------------------

export type AssignmentRow = {
  id: string;
  name: string;
  email: string;
  company: string | null;
  groupId: string | null;
  status: "invited" | "joined";
};

/** "" = everyone, "none" = people without a group, otherwise a group id. */
export type GroupFilter = "" | "none" | (string & {});

export type AssignmentQuery = { q: string; group: GroupFilter; page: number };

export const ASSIGNMENT_PAGE_SIZE = 25;
export const ASSIGNMENT_SEARCH_MAX = 100;

type RawParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/**
 * Reads `?q=&group=&page=` for the assignment list. An unknown group id or a hand-edited value is
 * dropped instead of failing, so a stale link never breaks the page.
 */
export function parseAssignmentQuery(params: RawParams, groupIds: readonly string[]): AssignmentQuery {
  const q = first(params.q).trim().slice(0, ASSIGNMENT_SEARCH_MAX);
  const rawGroup = first(params.group);
  const group: GroupFilter = rawGroup === "none" || groupIds.includes(rawGroup) ? rawGroup : "";
  const page = z.coerce.number().int().min(1).catch(1).parse(first(params.page) || 1);
  return { q, group, page };
}

/** Name, email or company contains every word (accents and case ignored); then the group filter. */
export function filterAssignments<T extends AssignmentRow>(rows: readonly T[], query: Pick<AssignmentQuery, "q" | "group">): T[] {
  const words = normalizeText(query.q).split(" ").filter(Boolean);
  return rows.filter((row) => {
    if (query.group === "none" && row.groupId) return false;
    if (query.group !== "" && query.group !== "none" && row.groupId !== query.group) return false;
    if (words.length === 0) return true;
    const haystack = normalizeText(`${row.name} ${row.email} ${row.company ?? ""}`);
    return words.every((w) => haystack.includes(w));
  });
}

/** Name order (accents and case ignored), then id, so the list is stable between visits. */
export function sortAssignments<T extends Pick<AssignmentRow, "id" | "name">>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => normalizeText(a.name).localeCompare(normalizeText(b.name)) || a.id.localeCompare(b.id));
}

export function pageAssignments<T extends AssignmentRow>(rows: readonly T[], query: AssignmentQuery): Page<T> {
  return paginate(sortAssignments(filterAssignments(rows, query)), query.page, ASSIGNMENT_PAGE_SIZE);
}

/** Members per group id, plus `none` for people without a group. */
export function countByGroup(rows: readonly Pick<AssignmentRow, "groupId">[]): Map<string, number> {
  const counts = new Map<string, number>([["none", 0]]);
  for (const row of rows) {
    const key = row.groupId ?? "none";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** Link to the assignment list with these filters (keeps the event). */
export function assignmentHref(eventId: string, query: Partial<AssignmentQuery>): string {
  const sp = new URLSearchParams({ event: eventId });
  if (query.q) sp.set("q", query.q);
  if (query.group) sp.set("group", query.group);
  if (query.page && query.page > 1) sp.set("page", String(query.page));
  return `/organize/interests/groups?${sp.toString()}#assign`;
}

// ---------------------------------------------------------------------------------------------
// Server action inputs (zod)
// ---------------------------------------------------------------------------------------------

const id = z.guid({ message: "Invalid id." });

export const groupNameSchema = z
  .string({ message: "Enter a name." })
  .transform(normalizeGroupName)
  .pipe(
    z
      .string()
      .min(1, { message: "Enter a name." })
      .max(GROUP_NAME_MAX, { message: `Use at most ${GROUP_NAME_MAX} characters.` }),
  );

export const createGroupInput = z.object({ eventId: id, name: groupNameSchema });
export const renameGroupInput = z.object({ id, name: groupNameSchema });
export const moveGroupInput = z.object({ id, direction: z.enum(["up", "down"]) });
export const deleteGroupInput = z.object({ id });
export const setGroupRuleInput = z.object({ eventId: id, fromGroupId: id, toGroupId: id, allowed: z.boolean() });
export const setAttendeeGroupInput = z.object({ eventId: id, attendeeId: id, groupId: id.nullable() });
