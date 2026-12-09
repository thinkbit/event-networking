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
