# Interests & intents (NET-03)

Tags (NET-03-1) are described in README → "Interests & intents (NET-03)". This file covers
**attendee groups and group rules (NET-03-2)**.

## Screen: `/organize/interests/groups` ("Groups & rules")

Reached from the **Tags & groups** sidebar item; the **Tags | Groups & rules** links at the top
switch between the two halves and keep the selected event. Any org role of the event may edit
(RLS `can_manage_event`), the same as tags.

- **Groups.** Add a group (name trimmed, inner spaces collapsed, unique per event ignoring case),
  rename it inline, move it up or down, delete it (with a confirmation). Each row shows how many
  invited or joined people are in it and which groups it may request and be requested by. With no
  groups yet, the empty state offers one click to add Buyer, Seller, Sponsor and Speaker.
  Deleting a group removes its rules (FK cascade) and leaves its members without a group; existing
  requests and meetings stay.
- **Who may request whom.** A grid: rows are the group that **sends** the request, columns the
  group that **receives** it. Each box is one directional rule (`group_rules` row) and saves as soon
  as it is ticked or unticked (it springs back with a message if the save fails). The badges under
  the grid list the allowed pairs in words ("Buyer ↔ Seller", "Sponsor → Buyer"). The seed shows
  buyer↔seller, buyer↔sponsor, buyer↔speaker and seller↔speaker.
  - **No rules = everyone may meet** (`_group_pair_allowed`). The page says so, and unticking the
    last box asks for confirmation first.
  - Once rules exist, **people without a group can neither send nor receive requests**; a warning
    with the count links to the "No group" filter.
- **Assign attendees** (`#assign`). Every invited or joined attendee with a group select (one group
  each, or "No group"); the change saves at once. Filter by group or "No group" and search name,
  email or company (`?q=&group=&page=`, 25 per page). Removed attendees are not listed.
- Loading (`loading.tsx`), route error (`error.tsx`), a "could not load" block, and empty states for
  no events, no groups, no attendees and no matches. `/organize/interests` got the same loading and
  error files.

## Server rules

Migration `20261211090211_group_rules_complete.sql`:

- Trigger `attendee_groups_normalize`: trims group names and collapses inner spaces (the existing
  unique index on `lower(name)` then rejects "Buyer " next to "buyer" with 23505).
- **NW003 on a direct insert.** Trigger `meeting_requests_group_rule` (BEFORE INSERT, runs as the
  caller) raises **NW003** when an API client inserts a request that the event's group rules do not
  allow. Before, a direct insert got a generic RLS 42501; `request_meeting()` already answered NW003.
  It asks `group_rule_forbids_request(p_from, p_to)` (SECURITY DEFINER, `authenticated` only), which
  answers only about the caller's own joined row and a person the caller can already see in the same
  open event, so it reveals nothing new. Every other refusal (someone else's row, hidden or blocked
  person, closed event) is still RLS 42501.
- **Changes apply at once.** Every check reads `group_rules` live (`can_request_meeting`,
  `request_meeting`, `accept_meeting_request`, recommendations), so a new or removed rule applies to
  the next request. Nothing deletes or changes pending requests; `accept_meeting_request()` still
  checks the rule when the recipient accepts, so a pending request between groups that may no longer
  meet cannot be accepted (NW003) until the rule is back.
- The **Request meeting** button on a profile (`/directory/[id]`) shows only when
  `can_request_meeting()` is true, which includes the group rule; otherwise the page says requests
  with this person are not available.

## Code

- `src/lib/domain/groups.ts`: `buildRuleGrid`, `describeRules`, `ruleStatus`, `isLastRule`,
  `groupReach`, `liveRules`, the assignment filter/sort/paging (`parseAssignmentQuery`,
  `filterAssignments`, `pageAssignments`, `countByGroup`, `assignmentHref`) and the zod inputs.
  Uses `isGroupPairAllowed` from `@/lib/domain/matching`, the twin of `_group_pair_allowed`.
- `src/app/(app)/organize/interests/groups/actions.ts`: `createGroup`, `renameGroup`, `moveGroup`,
  `deleteGroup`, `setGroupRule` (checks `can_manage_event` first; a repeated tick is a no-op),
  `setAttendeeGroup` (updates only `group_id`).
- `src/lib/organizer/groups.ts`: `loadGroupSetup()` (groups, rules, attendees; organizer-only,
  registered in `src/lib/attendee/data-access.test.ts`).
- Components: `group-manager.tsx`, `group-rules-grid.tsx`, `assign-group-select.tsx`,
  `interests-tabs.tsx` in `src/components/interests/`.

## Tests

- `supabase/tests/group_rules.test.sql` (46 checks): seed rules, who may create/rename/delete
  groups and rules, assignment (one group each, no cross-event group, attendees cannot move
  themselves), NW003 through the RPC and on direct inserts, people without a group, a removed rule
  leaves the pending request and blocks new ones at once, a new rule applies at once, no rules =
  everyone, anon cannot call the helper.
- `supabase/tests/rls_test.sql`: the two direct-insert group-rule checks now expect NW003 instead of 42501.
- `src/lib/domain/groups.test.ts`, `src/app/(app)/organize/interests/groups/actions.test.ts`.
