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
