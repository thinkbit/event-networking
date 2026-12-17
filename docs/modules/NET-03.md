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
  **A group that still has invited or joined people cannot be deleted** (NET-03-3, `NW019`): the
  trash button explains that they must be moved to another group (or "No group") first. Deleting an
  empty group removes its rules (FK cascade); existing requests and meetings stay.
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

## Test and security check (NET-03-3)

Everything of NET-03-1 and NET-03-2 was tested again from the outside and its own code was
reviewed: every server action, every page and every database path of tags, categories, groups,
rules and the attendee's picks.

### What is covered

| Done-when item | Where |
|---|---|
| Unit tests: tag limits, offer/seek rule, group-rule lookup in both directions | `src/lib/domain/interests-rules.test.ts` (20 tests; the 16 group pairs mirror the SQL matrix) |
| Attendees cannot create tags, categories, groups or rules; other orgs cannot read or edit them | `supabase/tests/interests_intents_security.test.sql` sections 1 and 2 (attendee, org 2 owner vs org 1 event and the other way round, anon, platform admin read-only) |
| `can_request_meeting` is false for every pair without a rule and true for each seed rule | same file, section 3: all 16 ordered group pairs (8 true = the seed rules, 8 false), people without a group, and "only about the caller's own row" |
| Playwright: pick interests and offers, see them on the profile page | `e2e/interests-intents.spec.ts` (test 1; puts the seed tags back at the end) |
| Playwright: a seller cannot request a meeting with another seller | `e2e/interests-intents.spec.ts` (test 2; also checks `/requests?to=` by hand and that seller -> speaker still works) |
| Tag, category, group and rule actions: organizer role on the server, zod, no SQL or stack in errors | `src/app/(app)/organize/interests/actions.test.ts` (tags and categories), `.../groups/actions.test.ts` (groups, rules, assignment), `src/lib/domain/tag-input.test.ts` (`firstIssue` over every input schema) |
| An attendee cannot attach a tag of another event or an archived tag through the API | `interests_intents_security.test.sql` section 4 (direct inserts and `set_my_tags`, every kind), `src/app/(app)/profile/tag-actions.test.ts` |
| Deleting a group that still has attendees is blocked with a clear message | `supabase/tests/group_delete_guard.test.sql` (15 checks) and `groups/actions.test.ts` |

### Security review: what was checked

- **Authorization.** Every action starts with `requireOrganizer()` (tags, categories, groups, rules,
  assignment) or `requireUser()` (`saveMyTags`), which redirects before any query. The per-event
  decision is RLS (`can_manage_event`, `is_my_attendee`), so a signed-in organizer of org A who
  sends an event or tag id of org B gets "You are not allowed to do this." and changes nothing;
  `setGroupRule` additionally asks `can_manage_event` first. Tests call each action as a visitor,
  as a user without an organizer role, and with ids RLS hides.
- **Validation.** Every action input goes through zod on the server before any query (ids,
  names trimmed and limited to 100 characters, directions, booleans, at most 10 tags per kind).
  The database repeats the rules (`attendee_tags_rules`, check constraints, composite foreign keys).
- **Errors.** Every failure goes through `errorMessage()` or a fixed sentence: no SQL, table or
  constraint names, hints or stack traces reach the page. Route `error.tsx` files show fixed text.
- **Cross-event data.** A tag of another event is refused twice: the action only knows this event's
  tags, and `attendee_tags_rules` answers `NW005`. Archived tags are refused with `NW009` in the
  action, `set_my_tags` and a direct insert. A rule or tag cannot reference another event's group or
  category (composite foreign keys, `23503`).
- **Information.** `can_request_meeting()` answers only about the caller's own row (or an
  organizer's event). The new delete guard counts attendees as `SECURITY DEFINER` but only raises
  `NW019`; it never says who is in the group, and a non-organizer's delete is a silent no-op.

### Fixes made in this stage (each has a test that fails without it)

1. **A group with people could be deleted** (NET-03-2 behaviour): its members silently lost their
   group and, once the event had rules, could neither send nor receive requests. Now the trigger
   `attendee_groups_block_delete` raises **`NW019`** while an invited or joined attendee is in the
   group (removed attendees do not count; deleting a whole event or organization still cascades).
   Migration `20261213143856_group_delete_guard.sql`; tests `group_delete_guard.test.sql`, the
   `NW019` message in `errors.ts`, and `groups/actions.test.ts`. `group_rules.test.sql` was changed
   to move the members out before deleting (its old check expected the unsafe behaviour).
2. **Raw validation wording on a hand-made request.** A payload with a missing field or the wrong
   shape showed the validation library's text ("Invalid input: expected object, received
   undefined"). `firstIssue()` now shows one plain line for that wording and keeps the messages
   written for people. Tests: `tag-input.test.ts`, `actions.test.ts`, `tag-actions.test.ts`.

### Not changed (design, not bugs)

- `requireOrganizer()` only proves the user is staff of *some* organization; RLS makes the real
  per-event decision (documented in `src/lib/auth/session.ts` and CLAUDE.md).
- Any org role (owner, admin, staff) may edit tags, as documented in NET-03-1. Groups and rules were
  the same until bug #90: they are now owner/admin only (see "Bug #90" below).
- Organizers may insert `attendee_tags` for their own event's attendees (policy
  `attendee_tags_insert_own_or_managers`); the same trigger rules apply to them.

### Running the checks

```bash
npm run lint && npm run typecheck && npm test && npm run build
bash supabase/tests/run.sh                 # SQL tests (README "Testing the database")
npm run test:e2e -- e2e/interests-intents.spec.ts   # needs the local stack: db:start + .env.local
```

## Polish: accessibility and wording (NET-03-4)

A pass over every screen of the module at 375 px and 1440 px. The module's section of the README
has the user-facing summary; this is what changed in the code.

- **One vocabulary per kind.** `TAG_KIND_LABELS` (`src/lib/domain/tags.ts`) now holds `title` (picker,
  first person: "I offer"), `group` (lists about anyone: "Offers", used by chips, the person page and
  the directory filter), `noun` (one tag: "offer") and `list` (announcements: "what you offer").
  Before, a person's card said "I offer:" about someone else and the person page said "Offers".
- **Not by colour alone.** `src/components/interests/tag-kind.tsx` gives each kind an icon (lightbulb,
  gift, magnifying glass). It sits on the picker headings, on the chip row labels and on each chip;
  the words are always next to it.
- **Tag picker** (`tag-picker.tsx`): every tag button has an `aria-label` with its kind ("Payments,
  offer") and, when it cannot be picked, why ("(already in I'm looking for)", "(archived)"); tags are
  grouped in lists named by category and kind; a polite live region announces each change with the
  count ("Fintech added to your interests. 2 of 10 picked."); the counter has a screen-reader
  wording ("3 of 10 picked"); "unsaved changes" is a live region; tags and Save are 44 px tall on a
  phone. Pure keyboard use works with the native buttons: Tab, Space and Enter.
- **Rules grid** (`group-rules-grid.tsx`): below 640 px one `fieldset` per sending group with a full-width
  tick row per receiving group (no scrolling at all); from 640 px the table, whose boxes now sit in a 40 px
  label so they are easy to hit. A visible focus outline on both. Both layouts share one state, and the
  hidden one is `display: none`, so a screen reader only meets one set of 16 boxes.
- **Tag editor and group manager**: the Rename, Save, Cancel and Escape paths return focus to the
  Rename button instead of dropping it; long names show in full as a tooltip; moving a tag, category
  or group up or down says "Fintech moved up." in the toast (`movedMessage`), so it is not silent for a
  screen reader.
- **Tests.** `e2e/interests-accessibility.spec.ts` (axe on the tag picker, tag editor, rename field
  and rules grid; no sideways scrolling; 44 px targets; keyboard picking with live announcements;
  distinct icons; ticking a rule with Space) and `/organize/interests/groups` added to the page list of
  `e2e/ui-consistency.spec.ts` (light and dark). `interests-rules.test.ts` checks the words per kind and
  `movedMessage`. As in the other a11y specs, axe-core is not a dependency (MPL-2.0, test tool only).
- **Checked without a browser:** axe-core ran over the rendered picker, tag editor, rules grid, group
  manager and chips in jsdom (structure, names, roles, ARIA: no violations). Colour contrast needs a real
  page and is covered by the Playwright specs, which need the local stack.

## Onboarding questions (NET-03-5)

Optional stretch of the module: questions the organizer adds, whose answers count as tags in matching.
The README's Interests & intents section has the user-facing summary; this is how it works.

### Screens

- **`/organize/interests/questions`** ("Onboarding questions", third tab of Tags & groups, keeps the
  selected event). Any org role of the event may edit (RLS `can_manage_event`), like tags and groups.
  - **New question**: the prompt (trimmed, inner spaces collapsed, 1-200 characters), "Answers"
    (single choice or multiple choice) and a "Required" tick box. At most 20 questions per event.
  - Each question is a card with its badges (Single/Multiple choice, Required/Optional, and
    "No answers yet: attendees do not see it"), Edit (the same three fields inline; Save, Cancel and
    Escape return focus to the Edit button), Move up/down, and Delete with a confirmation.
  - **Answers**: pick the tag the answer adds (a select grouped by category; archived tags and tags the
    question already uses are left out) and, optionally, the answer text (defaults to the tag's name).
    Each answer shows the interest it gives; Remove takes it out. At most 20 answers per question.
  - A warning above the list counts questions without answers. Without any tags the page says to add tags first.
- **`/onboarding`** ("A few questions"): one fieldset per question (legend = prompt + "(required)" or
  "(optional)", a "Pick one." / "Pick all that apply." hint), native radio buttons or check boxes in 44 px
  rows, and under each answer the interest it adds when that differs from the answer text. "Save and see
  recommendations" checks the required questions first: a missing one shows its message inside the
  fieldset (`role="alert"`, `aria-invalid`, `aria-describedby`) and focus moves to its first answer. An
  optional single-choice answer can be taken back with "Remove my answer".
- **`/profile` → "Your answers"**: the same form ("Save answers"), with a warning while the answers are
  still pending. After a save the tag picker below is rebuilt from the database (it is keyed by the
  answers), so it shows the interests the answers added or removed.

### When attendees see the questions

`onboardingPending()` (a navigation rule in the app, not a permission) is true when
the event has at least one question with answers and the attendee either never saved them
(`onboarding_submissions` has no row) or a required question has no answer. Then:

- `joinEvent()` sends a **new** attendee to `/onboarding?joined=new` instead of `/profile?joined=new`
  when the event has any answer option (an already-joined person still goes to the profile);
- `/recommendations` redirects to `/onboarding`. A question added later that is optional does not send
  anyone back; a required one does.

### Database

Migration `20261214055658_onboarding_questions.sql`:

| Table | Columns | RLS |
|---|---|---|
| `onboarding_questions` | `prompt`, `kind` (`single`/`multiple`), `required`, `sort_order` | select: organizers, the event's attendees, platform admin; insert/update/delete: `can_manage_event` |
| `onboarding_options` | `question_id`, `tag_id` (composite FKs to the same event), `label`, `sort_order`; unique `(question_id, tag_id)` | same as questions; a trigger refuses moving an option to another question (`NW003`) |
| `onboarding_answers` | `attendee_id`, `question_id`, `option_id` (FK `(event_id, question_id, option_id)`) | select: `is_my_attendee`, `can_manage_event`, platform admin; insert/update/delete: `*_none` policies and revoked privileges |
| `onboarding_submissions` | `attendee_id` (PK), `submitted_at` | same as answers |

Deleting a tag, a question or an option cascades to the answers; interests already given stay.

`set_my_onboarding_answers(event, option_ids)` (SECURITY DEFINER, `search_path = ''`, `authenticated` only):

1. the caller's joined attendee row (`NW003`), no null ids (`22004`), every option of this event (`NW005`),
   at most one answer per single-choice question (`NW021`), every required question that has answers
   answered (`NW022`); the attendee row is locked so two saves cannot interleave;
2. replaces the answers;
3. removes from the caller's **interests** the tags of answers no longer given, unless another chosen
   answer still gives them, then adds the tags of the chosen answers as interests (archived tags skipped).
   Inserts go through `attendee_tags_rules`, so more than 10 interests is `NW010` and nothing is saved;
4. upserts `onboarding_submissions`.

Known trade-off: an interest that the attendee had picked by hand *and* that an answer gives is removed
when that answer is changed (the database does not record where an interest came from). The attendee can
pick it again in the tag picker.

### Code

- `src/lib/domain/onboarding.ts`: `buildQuestions`, `answersFromRows`, `toggleAnswer`, `checkAnswers` /
  `missingRequired` / `answerProblemMessage` (mirror NW005/NW021/NW022), `answersToTags` and
  `interestChanges` (mirror step 3 above), `onboardingPending`, and the zod inputs.
- `src/lib/interests/onboarding.ts`: `loadOnboardingQuestions`, `loadMyOnboarding`, `loadMyAnswerIds`.
- Actions: `src/app/(app)/organize/interests/questions/actions.ts` (`createQuestion`, `updateQuestion`,
  `moveQuestion`, `deleteQuestion`, `addOption`, `deleteOption`; `requireOrganizer()`, zod, RLS) and
  `src/app/(app)/onboarding/actions.ts` (`saveMyAnswers`; `requireUser()`, zod, shared checks, then the RPC).
- Components: `question-editor.tsx`, `onboarding-form.tsx`, `profile-onboarding-section.tsx` in
  `src/components/interests/`.
- Error codes `NW021`, `NW022` in `src/lib/domain/errors.ts` and the README.

### Tests

- `supabase/tests/onboarding_questions.test.sql` (41 checks): who may write and read questions, options,
  answers and submissions (staff, attendee, another org, anon); normalization and check constraints; a
  tag of another event; moving an option; NW022, NW021, NW005, 22004 and NW003 through the RPC; direct
  inserts refused; answers become interests, changing them removes and adds the right tags (and keeps a
  tag another answer still gives), seeks untouched; `_is_match` turns true after answering; archived
  tags skipped; deleting a question; NW010 with nothing half-saved; a required question without answers.
- `src/lib/domain/onboarding.test.ts`: mapping answers to tags, interest changes, required-question and
  single-choice checks, `onboardingPending`, zod inputs.
- `src/app/(app)/organize/interests/questions/actions.test.ts`, `src/app/(app)/onboarding/actions.test.ts`,
  and `src/app/(app)/event-actions.test.ts` (join goes to `/onboarding` when there are questions).
- `e2e/onboarding-questions.spec.ts` (375 px and 1440 px): the organizer adds a required question with two
  answers; the attendee is redirected from recommendations, cannot skip it, answers, and changes the
  answer on the profile while the interests follow; **axe finds no critical or serious issue** on the
  editor (empty, with answers, editing) and the attendee screen (also with the required message showing);
  no sideways scrolling. `/organize/interests/questions` was added to `e2e/ui-consistency.spec.ts`.

## Bug #90: staff could change the group rules

Group rules and groups are event setup, which belongs to the organization's owners and admins
(SCOPE.md: staff run the event day). The write policies on `group_rules` and `attendee_groups` used
`can_manage_event()`, which includes staff, so a staff member could tick or untick rules, and delete
a group (its rules go with it by FK cascade), rename or add one.

- Migration `20261217022543_group_setup_owner_admin.sql`: new helper
  `networking.can_configure_event(event)` (owner/admin of the event's org, only about the caller);
  INSERT/UPDATE/DELETE on `group_rules` and `attendee_groups` use it. SELECT is unchanged (staff,
  the event's attendees and platform admins still read them). Putting an attendee in a group
  (`attendees.group_id`) is unchanged: any org role may still do it. `duplicate_event()` was already
  owner/admin only.
- Actions: `setGroupRule`, `createGroup` and `moveGroup` call `can_configure_event` first and answer
  "Only owners and admins can change groups and rules." without writing; `renameGroup` and
  `deleteGroup` get no row back from RLS and answer "not allowed".
- Screen: for staff the rules grid is shown with disabled boxes, the group list without add, rename,
  move or delete controls, and a "View only" notice. Assigning attendees stays available.
- Tests: `supabase/tests/group_setup_owner_admin.test.sql` (staff read but cannot insert, update or
  delete rules or groups; owner and admin can; the helper answers only about the caller; anon cannot
  call it), `group_rules.test.sql` and `group_delete_guard.test.sql` now write as the owner,
  `groups/actions.test.ts` (staff refused before any write), and journey step 8b in
  `e2e/organizer-setup.spec.ts` (no longer marked `test.fail`).
