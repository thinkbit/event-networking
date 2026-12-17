# NET-01 Events & organizers

## Stage 1: Core (NET-01-1)

### Screens
| Route | Who | What |
|---|---|---|
| `/organize/events` | any org role | Events of the caller's organizations (newest start date first) with status, dates, venue, time zone. "New event" for owners/admins. Empty state when there are none. |
| `/organize/events/new` | owner, admin | Create an event: organization (if several), name, start/end date, time zone (Asia/Manila by default), venue, description. Starts as **draft**. |
| `/organize/events/[id]` | any org role | Details. Owners/admins edit the details and move the status draft → open → closed (closing asks for confirmation). Staff see a read-only view. Unknown ids, malformed ids and events of other organizations all return **not found**. |
| `/organize/events/organizers` | any org role | Organizers of an organization (`?org=<id>` when the caller is in several). Owners add/change/remove owner, admin and staff; admins add/change/remove admin and staff. Removing or demoting the last owner fails with a clear message. |

### Rules
- Validation (server, zod): `src/lib/domain/events.ts` → `parseEventInput()` (blank name, end before start, invalid date, unknown time zone, lengths), `parseOrganizerInput()`. Field messages are shown next to the inputs; nothing is written when validation fails.
- Status lifecycle: `canTransitionEventStatus()` / `nextEventStatus()`: only draft → open and open → closed. The DB trigger `events_status_transition` enforces the same (NW004).
- Roles: `canEditEvents()` (owner, admin), `canAssignOrgRole()` / `assignableOrgRoles()` (owner role is owner-only), `lastOwnerError()`.
- Event slugs are generated from the name (`eventSlug()`), with a short random suffix when the slug is already used in the org.
- `/organize` pages filter events by the caller's **own** org roles on top of RLS, so events the caller can read only as an attendee or platform admin never appear there.
- Server actions: `src/app/(app)/organize/events/actions.ts` (`createEvent`, `updateEvent`, `changeEventStatus`), `src/app/(app)/organize/events/organizers/actions.ts` (`addOrganizer`, `changeOrganizerRole`, `removeOrganizer`). Loaders: `src/lib/organizer/events.ts`.

### Database (`20261209094240_events_organizers_core.sql`)
- **Changed:** `events` update policy is now owner/admin only (`events_update_org_managers`, replaces `events_update_staff`). Staff still read events. `rls_test.sql`'s "staff can edit their org's event" check now expects no update.
- **New trigger** `events_status_transition`: draft → open → closed only, else `NW004`.
- **New RPC** `add_org_role(org, member_email, member_role)` → org_roles id. Owners/admins only, owner role by owners only. Looks the account up by email (case-insensitive). Errors: `NW003` not allowed, `NW005` no account with that email (they must sign in once first), `23505` already an organizer, `22023` unknown role. Changing and removing roles use plain update/delete under the existing `org_roles` policies; `org_roles_keep_owner` keeps the last owner (`23514`).

### Tests
- Unit: `src/lib/domain/events.test.ts` (dates, status transitions, time zones, input parsing, slugs, role rules).
- SQL: `supabase/tests/events_organizers.test.sql` (36 checks: create as draft in Asia/Manila, rejected dates/name/time zone, lifecycle, staff read-only, cross-org not found and isolated lists, add/change/remove organizers, last owner kept, anon denied).

### Not in this stage
Creating an organization from the UI, attendee invites / CSV import / join code (NET-01-2), deleting events.

## Stage 2: Complete (NET-01-2)

### Screens
| Route | Who | What |
|---|---|---|
| `/organize/attendees` | any org role | Per event (`?event=<id>`, otherwise the current event): join code card, CSV import, invite list. Own `loading.tsx` (skeleton) and `error.tsx`; empty states for no events, no invites, no matches and a failed list load. |
| `/organize/events/[id]` | any org role | Now also shows the join code card with a link to the invites page. |

**Join code card** (`src/components/invites/join-code-card.tsx`): the code and the `/join/<code>` invite link with copy buttons, the join mode (invite-only or open) and a note when the event is draft or closed. Owners/admins can **Regenerate code** (with a confirm): the old code then fails with NW005.

**CSV import** (`src/components/invites/import-invites.tsx`): upload → validation report → confirm.
- Header row with `name`, `email`, `company`, `group` (any order and case; aliases such as "Email address", "Full name", "Organization", "Attendee group"). Name and email are required. At most 2,000 rows and 1 MB.
- The report counts rows to add, duplicates (already on the list, or repeated in the file), invalid emails, unknown groups (matched by name, case-insensitive) and other problems, and lists every row that will not be added (first 200).
- Nothing is written before **Add N invites**. Confirming rebuilds the report from the same CSV on the server and calls `import_invites()`, which skips any email already in the event, so importing the same file twice adds nobody.
- Each new attendee gets one queued `event.invite` outbox row (payload: attendee_id, name, event_name, join_code). Nothing sends real email.

**Invite list**: search by name, email or company (`?q=`), filter by status (`?status=invited|joined`), with counts for All, Invited and Joined. Removed attendees are not listed. Shows up to 500 rows at once; the counts and search cover the whole list.

### Rules and code
- Pure logic: `src/lib/domain/invite-import.ts` (`parseCsv`, `mapHeader`, `buildImportReport`, `isValidInviteEmail`, `filterInvites`, `countInvites`, query parsing), tests in `invite-import.test.ts`.
- Server actions: `src/app/(app)/organize/attendees/actions.ts` (`importInvites` with preview/confirm/reset steps, `regenerateJoinCode`). Loaders: `src/lib/organizer/invites.ts`.
- Joining is unchanged: `join_event()` links an invited row whose email matches the caller's confirmed email; any other email on an invite-only event gets NW007.

### Database (`20261209121928_invites_join_code.sql`)
- **New RPC** `import_invites(event, rows jsonb)` → `{submitted, added, skipped}`. Organizers of the event (owner, admin, staff, matching the attendees insert policy). One statement inserts the attendees with `on conflict (event_id, lower(email)) do nothing` and queues the outbox rows for the inserted ones only; the import is audited (`attendees.imported`). Errors: NW003, NW005, 22023 (not an array, more than 2,000 rows), 23503 (group of another event), 23514 (invalid row).
- **New RPC** `regenerate_join_code(event)` → new code. Owners/admins only (staff: NW003; unknown event or another org: NW005). Retries on a code collision; audited (`event.join_code_regenerated`).
- No new tables.

### Tests
- SQL: `supabase/tests/invites.test.sql` (24 checks: import adds only new emails as invited, in-file and existing duplicates skipped, one queued invite each, re-import adds nobody, invalid rows and foreign groups rejected with nothing written, staff can import but other orgs, attendees and anon cannot, regenerate by owner only, old code fails with NW005, an invited email joins with the new code, any other email gets NW007).

## Stage 3: Test (NET-01-3)

### Security fixes
- **403 on every organizer action.** `createEvent`, `updateEvent`, `changeEventStatus`, `addOrganizer`, `changeOrganizerRole`, `removeOrganizer`, `importInvites` and `regenerateJoinCode` return `status: 403` with no write when the caller is not allowed (staff for owner/admin actions, or not an organizer of the event's org). Another org's event and an unknown id return the same answer, so the response does not reveal whether an event exists. Staff asking for a role "change" to the same role now get 403 too (before, they got `ok`).
- **No echo of form input.** `changeEventStatus` no longer puts the submitted status into its error message; only known status names are shown.
- **CSV rows are validated with zod** (`inviteRowSchema` in `src/lib/domain/invite-import.ts`): name and company length and control characters, email format. Blank and all-blank spreadsheet rows are skipped and the report keeps the real line numbers (a quoted cell with line breaks counts its lines). Limits are unchanged and checked on the server for both the uploaded file and the hidden `csv` field: 1 MB, 2000 rows.
- **Formula cells are stored as text.** A name or company that starts with `=`, `+`, `-`, `@`, tab or carriage return gets a leading `'` (OWASP CSV injection), in the app (`csvSafeText`) and again in `import_invites` (`networking._csv_safe_text`). An email that starts like that is refused (row "invalid email" in the app, 23514 in the database).
- **Join attempts are rate-limited per user.** After a failed `join_event` the app calls `record_join_failure()`; `join_event` raises **NW012** once the caller has 10 failures in the last 15 minutes. Unknown, draft, closed and uninvited codes all count and all get NW012 once blocked, so repeated wrong codes do not reveal whether an event exists. Unknown codes always answer NW005, whatever org the event is in.
- **Errors never pass database text through.** `errorMessage()` maps known codes to fixed messages and everything else to "Something went wrong"; tests cover SQL text, constraint names and another org's event name.

### Database (`20261210051600_net01_security.sql`)
- Table `join_failures` (user_id, created_at; RLS on; the user reads only their own rows; no client can insert, update or delete: only `record_join_failure()` writes). Rows older than a day are cleared on each insert.
- `record_join_failure()` (SECURITY DEFINER, signed-in users), `_join_failures_recent(uid)` and `_csv_safe_text(text)` (internal, not callable by clients).
- `join_event` and `import_invites` are re-created with the limit and the formula guard.

### Tests
- Unit: `src/lib/domain/events.test.ts` (dates, crafted dates and time zones, status transitions), `src/lib/domain/invite-import.test.ts` (blank, malformed, duplicate and formula rows, 10,000-row and >1 MB files), `src/lib/domain/errors.test.ts` (NW012, no leaked database text).
- Actions (vitest with a fake Supabase client, `src/test/fake-supabase.ts`): `organize/events/actions.test.ts`, `organize/events/organizers/actions.test.ts`, `organize/attendees/actions.test.ts`, `event-actions.test.ts`. Each asserts 403 and no write for staff and other orgs, and the rate-limit calls.
- SQL: `supabase/tests/net01_security.test.sql` (47 checks): cross-org read, update and delete of events and attendees; staff vs status, roles and join code; attendee vs invite list; `join_event` NW006 (draft, closed), NW007 (uninvited), NW005 (unknown); the rate limit; formula cells.
- End-to-end: `e2e/events-invites.spec.ts` signs in as organizer01@example.com, creates an event, opens it, imports a 3-row CSV and sees 3 invited attendees. Run it with `npm run test:e2e` on the local stack (Supabase + Mailpit), like `profile-directory.spec.ts`.

### Notes
- Removed attendees still count as duplicates on import (the unique index covers every status), so re-inviting a removed person needs their row restored, not a new import.
- Known gaps tracked as issues: a client that calls the `join_event` RPC directly (not through the app) is not counted by the limit (#54), and `add_org_role` answers differently for emails with and without an account (#55).

## Stage 4: Polish (NET-01-4)

A UX and accessibility pass over the whole module at 375 px and 1440 px. No new tables, migrations or RLS changes.

### What changed
| Area | Before | Now |
|---|---|---|
| Import report | A three-column table that made the page scroll sideways at 375 px (415 px wide); problems like "Email is missing." in a separate column | A list: "Row 4: email is missing" plus a label (Invalid email, Duplicate, ...) and the name and email. Row numbers are file lines, so they match a spreadsheet (header = row 1). `describeImportRow()` builds the sentence; the messages in `invite-import.ts` are lower-case fragments written to follow "Row N: " |
| Focus after an action | Fell to the page body after "Check file", "Add N invites" and a failed save | Moves to the "Validation report" heading, to the result message, to the file field after a file error, and to the error summary of the event form |
| Event form | Errors only next to the fields, a screen-reader-only "Check the highlighted fields." | A visible summary ("3 things need fixing...") whose links focus each field, "*" on required fields with a note, field errors unchanged |
| Confirm steps | `window.confirm` (close event, regenerate code, remove organizer) | One `ConfirmAction` dialog (`src/components/events/confirm-action.tsx`): focus goes into it, Escape or Cancel puts focus back on the button, nothing is submitted until confirm |
| Join code card | "Copy invite link" button whose visible text was "Copy link" (axe serious `label-content-name-mismatch`), `aria-label` on a plain `<p>` | Visible, matching button text ("Copy code", "Copy link"), the code spelled out for screen readers, a message when copying fails |
| Invite list | Rows were `display: grid` on a table (loses table semantics on some screen readers), 5 columns | A real table at every width: Name and Status at 375 px (email, company and group under the name), all columns from 768 px; names are row headers |
| Organizer role picker | Option text held each role's whole description (clipped on a phone) | Role names only, with a hint pointing to the Roles list |
| Dates | "Dec 10, 2026"; no times anywhere | Day first: "10 – 11 Dec 2026"; times as "10 Dec 2026, 9:00 AM" in the event's time zone: the event page shows when it was created, the invite list when each person joined |

### Rules and code
- `src/lib/format.ts` (added, nothing existing changed): `formatEventDay`, `formatEventDayRange`, `formatEventDateTime(instant, timeZone)`. The time is built from `Intl` parts so it never holds a narrow no-break space. `formatEventDates()` is unchanged because the attendee pages of other modules still use it.
- `loadInvites()` also returns `joinedAt`; `InviteListItem.joinedAt` is optional.
- New shared building blocks: `ConfirmAction` and `RequiredMark` (`src/components/events/`).

### Tests
- Unit: `src/lib/format.test.ts` (day ranges, times in Asia/Manila and America/Los_Angeles, midnight and noon, bad input), `src/lib/domain/invite-import.test.ts` (`describeImportRow`: "Row 3: email is missing", real file lines after blank lines and multi-line cells), `src/components/events/events-polish.test.tsx` (labels tied to every field, required marks, copy buttons, no `aria-label` on plain text, problem list is a list and not a table).
- End-to-end: `e2e/events-accessibility.spec.ts` (local stack, both viewports): axe on the events list, new event form (also with errors), event page, organizers, invite list (three states) and import report; no sideways scroll and no clipped controls on the form, event page, invite list and report; import by keyboard only (focus ring visible, focus lands on the report and on the result); dates and times in the event time zone; copy buttons and the regenerate dialog by keyboard.

### Checked by hand
Rendered every page of the module at 375 px and 1440 px with a stub of the Supabase API (fake data), ran axe 4.14 (wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa, best-practice) on each: 0 violations after the fixes (before: 1 serious on the join code card, plus sideways scrolling and lost focus in the import report).

## Stage 5: Stretch (NET-01-5)

### Screen
- **Duplicate event** (`/organize/events/[id]/duplicate`, linked from the event page for owners and admins): name of the new event (prefilled "<name> (copy)"), start and end dates (blank; typing a start date fills the end date with the original length), a live note on where the meeting windows land, and lists of what is copied and what is not. Staff who open the URL see the lists and a note instead of the form. After saving, the copy's event page says it was duplicated, and how many meeting windows were outside the new dates, if any.

### Rules
- Owners and admins of the source event's org only (`canEditEvents`). `duplicateEvent` (`src/app/(app)/organize/events/duplicate-actions.ts`) returns `status: 403` with no database call for staff, other orgs and unknown ids; a database NW003 or NW005 also maps to 403.
- Name and dates are validated with zod on the server (`parseDuplicateInput` in `src/lib/domain/event-duplicate.ts`): name required, single line, at most 120 characters; both dates required and real; the end not before the start.
- **Copied**: name (as entered; blank means "<name> (copy)"), description, venue, time zone, join mode, settings, tag categories, tags (archived tags are left out: they were retired), attendee groups, group rules, locations (name, active, order, reserved group mapped to the copied group) and meeting windows.
- **Dates**: each window's day moves by (new start − old start) days and keeps its local start time, length, slot length and breaks; a window whose new day is outside the new dates is left out and counted (`windows_skipped`). `generate_slots()` then builds the copy's slots from its own windows.
- **Not copied**: attendees and their tags, availability, meeting requests, meetings, messages, contacts, blocks, reports, recommendation actions, meeting feedback, outbox rows and the join code (the copy gets a new one). Status is always **draft**.
- The slug comes from the new name (`eventSlug`); if it is taken in the org, the function adds a short suffix.

### Database (`20261210174457_duplicate_event.sql`)
- `networking.duplicate_event(source_event, new_name, new_slug, new_starts_on, new_ends_on) → jsonb` (SECURITY DEFINER, `search_path = ''`, authenticated only): one transaction; returns `{event_id, tag_categories, tags, groups, group_rules, locations, windows, windows_skipped, slots}` and writes `event.duplicated` to the audit log. Errors: NW003 (staff), NW005 (unknown event or another org, same answer), 23514 (dates). No new table.

### Tests
- SQL `supabase/tests/net01_duplicate.test.sql` (54 checks): what is copied (counts, names, rule pairs, reserved location, shifted windows and breaks, 17 new slots on the new dates, new join code, draft), what is left out (attendees, tags, availability, requests, meetings, participants, messages, contacts, blocks, reports, recommendation actions, feedback, outbox, archived tags), the source untouched, the audit row, name/slug/date handling and windows outside the dates, and who may call it (staff NW003, other org and attendee NW005, anon 42501, admin allowed).
- Unit `src/lib/domain/event-duplicate.test.ts`: copy name and length limit, date shift helpers, the window-day plan, form validation, the copied/left-out lists.
- Action `src/app/(app)/organize/events/duplicate-actions.test.ts`: 403 with no call for staff and other orgs, validation before any call, the RPC arguments, the redirect, no database text.
- End-to-end `e2e/events-duplicate.spec.ts`: axe (blank, errors, filled) on the duplicate screen, blank dates, the end date following the start, and the copy as a draft with a new code and nobody invited. Run with `npm run test:e2e` on the local stack.

### Security pass (after merge)
- `duplicate_event`: execute for signed-in users only (not `anon`/`public`), `search_path = ''`, role checked before anything is read or written; staff NW003, another org / attendee / unknown event NW005 (one answer). Crafted direct calls: an invalid slug or an over-long name is refused (23514), a null slug fails (23502); nothing is created.
- `duplicateEvent`: 403 with no database call for anyone but owners/admins of the source org; zod on name and dates; the role is checked again in the database; database text is never shown. The copy stays in the source org (there is no org parameter).
- The page: another org's event is "not found"; a failed load shows the generic error page with no error text; `/organize` is behind the organizer route guard.
- **Fixed:** the copy's notice read `skipped` from the URL with `Number()`, so a crafted link (`?duplicated=1&skipped=Infinity`) showed "Infinity meeting windows…". `parseSkippedParam()` (`src/lib/domain/event-duplicate.ts`) shows only a whole number 0 to 999 written as digits, otherwise nothing (unit test in `event-duplicate.test.ts`).
- Not changed (older than this stage, low risk): the database accepts an event name with a line break and dates from year 1 to 9999 from a direct write, as a direct `events` insert or update by an owner already does; the app's forms refuse both.
