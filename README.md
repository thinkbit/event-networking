# Event Networking

Multi-tenant networking app for events in the Philippines: organizers run events; attendees build a profile, get rule-based match recommendations, book 1:1 meetings at a table and time that never clash, chat once a meeting is accepted and exchange contacts by QR. See [SCOPE.md](SCOPE.md) for the product scope and [CLAUDE.md](CLAUDE.md) for code conventions.

Stack: Next.js 16 (App Router) · TypeScript · Tailwind v4 · shadcn/ui · Supabase (schema `networking`) · Vitest · Netlify.

Security: headers, rate limits, the RLS audit, storage limits, dependency audit and logging rules are in [SECURITY.md](SECURITY.md).

This scaffold ships the app shell, sign-in, role-based navigation with placeholder pages ("Coming in NET-xx"), the full data foundation (tables, RLS, helper functions, RPCs), fake seed data and tested domain helpers. Modules NET-01..NET-08 build the screens on top of it.

## Local setup (about 15 minutes, no cloud account needed)

Everything runs on your laptop: the app, and a full local Supabase (Postgres, Auth, Storage, Studio, and a mail catcher), loaded with this repo's migrations and fake seed data.

Requirements: Node 22 (`nvm use`), npm, and Docker Desktop or Rancher Desktop, running.

```bash
npm ci
npm run db:start             # first run downloads the Supabase images (a few minutes); applies migrations + seed.sql
npm run db:status            # prints the API URL and the anon (publishable) key
cp .env.example .env.local   # paste the anon key into NEXT_PUBLIC_SUPABASE_ANON_KEY
npm run dev                  # http://localhost:3000
```

| Local service | URL |
|---|---|
| App | http://localhost:3000 |
| Supabase API | http://127.0.0.1:54321 |
| Studio (tables, SQL editor) | http://127.0.0.1:54323 |
| Mailpit (sign-in codes land here) | http://127.0.0.1:54324 |

**Signing in locally:** enter any email on `/login`, open Mailpit, and type the 6-digit code. No real email is sent. Google sign-in is not set up locally.

`.env.local`:

| Variable | Local value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `http://127.0.0.1:54321` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | The anon (publishable) key from `npm run db:status` (a local-only key, safe for your machine only) |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` |

Useful commands: `npm run db:reset` (wipe and reload migrations + seed after you add a migration), `npm run db:stop` (free memory when you're done).
Both apps can run at the same time: Networking uses ports 3000 and 543xx, Membership uses 3001 and 544xx.
Never commit `.env.local` or paste keys into chat, issues or code. Your local database is yours: only the organizer applies migrations to the shared project.


## Module notes

Each module documents its screens, rules, tables, functions and SQL tests in its own file, `docs/modules/<KEY>.md` (for example `docs/modules/NET-04.md`). When you work on a module, add to or edit only that module's file; don't add module sections to this README.
### Events & organizers (NET-01)

For organizers (any org role). Screens, rules, tables, tests: `docs/modules/NET-01.md`.

- **Roles** (per organization, `org_roles`): **owner** does everything, including adding and removing owners; **admin** creates and edits events, changes their status, manages the join code and the invite list, and manages admins and staff; **staff** views events and runs the event day (can import invites, cannot create or edit events, change status, regenerate the code or manage organizers). An organization always keeps at least one owner. Platform admins (ThinkBIT) are read-only. Attendees are not organizers: anyone with a joined attendee row in an event, whatever their org role. Only people who have signed in once can be added as organizers.
- **Event statuses**: **draft** (organizers only; every new event starts here) → **open** (invited attendees can join and book meetings) → **closed** (nobody can join or book; final). Only these two steps exist, in this order; closing asks for confirmation. The database enforces the same order (`NW004`).
- **Invites** (`/organize/attendees`): import a CSV with `name`, `email` (both required), `company` and `group` (up to 2,000 rows, 1 MB). You get a report before anything is written; problems are listed in plain words that name the row ("Row 4: email is missing"), and row numbers match the spreadsheet (header = row 1). Confirming adds the new emails as **invited** and queues one `event.invite` row per person in the outbox (nothing is sent). Emails already on the list (any status) or repeated in the file are skipped, so importing the same file twice adds nobody. An invited person becomes **joined** when they join with a confirmed email that matches the invite; the list shows when, in the event's time zone. Removed attendees are not listed.
- **Join code**: every event has an 8-character code (letters and digits without 0, O, 1, I) and an invite link `/join/<code>`, shown with copy buttons on the event page and the invites page. The code works only while the event is **open**. In **invite-only** mode (the default) only emails on the invite list can join; in **open** mode anyone with the code can. Owners and admins can **regenerate** the code (after confirming): the old code and links stop working at once. After 10 failed attempts in 15 minutes a user is blocked for a while (`NW012`).
- **Duplicating an event (NET-01-5)**: owners and admins open an event and choose **Duplicate event** (`/organize/events/<id>/duplicate`) to start a new **draft** from it. The copy gets the name with " (copy)" (editable), the description, venue, time zone, join mode and settings, the tag categories and tags (not archived ones), attendee groups and group rules, locations (reserved locations stay reserved for the copied group) and meeting windows. The dates start blank: the organizer enters them (the end date follows the original length), meeting windows move by the same number of days as the start date and keep their local times, and the copy's slots are generated from its own windows; a window that lands outside the new dates is left out and the copy says so. The copy has a new join code and no attendees, invites, requests, meetings, messages or contacts; nothing is sent. Staff see the screen without the form, and the action answers 403 if called directly. One transaction in `networking.duplicate_event()` (audited as `event.duplicated`).
- **Dates and times** are shown day first in the event's own time zone: dates as "10 – 11 Dec 2026", times as "10 Dec 2026, 9:00 AM" (`formatEventDayRange()`, `formatEventDateTime()` in `src/lib/format.ts`). Times are stored as `timestamptz`.
- **Accessibility (NET-01-4)**: axe reports no critical or serious issues on the events list, event form, import report and invite list; the form, report and list fit at 375 px and 1440 px without sideways scrolling; every field has a visible label; the import flow, the confirm dialogs and the copy buttons work by keyboard, and focus moves to the next step after each action. Checked by `e2e/events-accessibility.spec.ts` (`npm run test:e2e`, local stack).

### Organizer dashboard (NET-08)

For organizers (any org role). Details, tests and checks: `docs/modules/NET-08.md`.

- **Figures** (`/organize`): attendees joined, profiles completed, requests sent, acceptance rate, meetings booked and meetings held, for all days or one event day, with a "Meetings by day" chart (text labels, outlined vs solid bars, same figures in a table). Counts have thousands separators and percentages one decimal ("62.5%"). Computed in the database by `event_dashboard()`.
- **Meetings table** (`/organize/meetings`): every meeting of the event with both attendees, group, location and status, in the event time zone; filter by day, status, location and attendee group, 25 per page. It scrolls sideways inside its card on a phone.
- **No-shows**: owners, admins and staff mark a meeting *Held* or *No-show* in the table (`mark_meeting_outcome()`, each change is audited; corrections between the two are allowed, cancelled meetings cannot be marked). Only *Held* counts in the dashboard figure "Meetings held"; a no-show stays in "Meetings booked" and shows as its status in the table.
- **Exports** (owners and admins only): CSV for attendees, meetings and feedback (the feedback file is totals per day since NET-07-5: meetings held, no-show and ratings given, never a name, note or answer), streamed in pages of 1,000 rows. Each export writes one audit row and the files never contain messages, notes or badge codes. Cells that start with `=`, `+`, `-` or `@` are neutralized.
- **Sponsor lead reports** (`/organize/leads`, NET-08-5): for each sponsor or exhibitor (an attendee in a group named *Sponsor* or *Exhibitor*), the people they **scanned** (badge QR) or **met** (a meeting marked held), with name, job title, company, how met and the note they chose to share. Any org role reads the report; owners and admins download it as CSV (audited, never an email address). A sponsor opens `/leads` ("My leads") to see and download only their own list, and decides per contact whether the note is shared (`contacts.note_shared`, off by default, switched off again when the note text changes). Database: `sponsor_lead_summary()`, `sponsor_leads()`, `export_sponsor_leads()`.

## UI consistency (NET-UI)

Every page uses the same layout, list, form, empty/loading/error and button patterns, the ThinkBIT brand colours come only from the theme tokens in `src/app/globals.css`, and dark mode works everywhere (theme toggle in the header: Light, Dark, System). The patterns and the component to use for each are in [`UI.md`](UI.md); read it before building or changing a page. `src/lib/ui-guard.test.ts` (part of `npm test`) fails on hard-coded colours, off-list button wording and hand-built tables, selects or page titles.

Check every page with axe at 375 px and 1440 px, light and dark (needs the local stack; axe-core is MPL-2.0, so it is not a dependency, see `e2e/a11y.spec.ts`):

```bash
AXE_CORE_PATH=/path/to/axe.min.js npm run test:e2e -- e2e/ui-consistency.spec.ts
```

Before and after (1440 px, fake seed data). The last column is the same page in dark mode.

| Page | Before | After | After, dark |
| --- | --- | --- | --- |
| Slots & locations (`/organize/schedule`) | ![Slots and locations before](docs/screenshots/schedule-before.png) | ![Slots and locations after](docs/screenshots/schedule-after.png) | ![Slots and locations after, dark](docs/screenshots/schedule-after-dark.png) |
| Meetings (`/organize/meetings`) | ![Meetings before](docs/screenshots/meetings-before.png) | ![Meetings after](docs/screenshots/meetings-after.png) | ![Meetings after, dark](docs/screenshots/meetings-after-dark.png) |
| My profile (`/profile`) | ![My profile before](docs/screenshots/profile-before.png) | ![My profile after](docs/screenshots/profile-after.png) | ![My profile after, dark](docs/screenshots/profile-after-dark.png) |

## Scripts

| Command | Does |
|---|---|
| `npm run dev` | Dev server |
| `npm run lint` | ESLint |
| `npm run typecheck` | Generates Next route types, then `tsc --noEmit` |
| `npm test` | Vitest unit tests (domain helpers, routes, navigation, input validation) |
| `npm run test:e2e` | Playwright end-to-end tests of the modules; need the local Supabase stack, see `docs/modules/NET-02.md` (not run by CI). Does not include the journeys below |
| `npm run test:journeys` | The six end-to-end journeys of `JOURNEYS.md` (NET-E2E); local stack with a freshly reset database, see "Journey tests" (run by CI) |
| `npm run audit:deps` | `npm audit` for high and critical issues (see SECURITY.md) |
| `npm run build` / `npm start` | Production build / serve |
| `bash supabase/tests/run.sh` | SQL/RLS tests against a throwaway local Postgres (see "Testing the database") |

Run `npm run lint && npm run typecheck && npm test && npm run build` before every PR (CI runs the same).

## Supabase setup (organizer, once per project)

The team shares one Supabase project; this app uses the `networking` schema.

1. **Apply the migrations** in `supabase/migrations/` in filename order: paste each file into Supabase → SQL Editor and run it, or use the CLI:
   `npx supabase init` (creates `supabase/config.toml` only), `npx supabase link --project-ref <ref>`, `npx supabase db push`.
   The data foundation enables the `btree_gist` extension (used by the "slots never overlap" constraint).
2. **Expose the schema** (required, otherwise every query fails with "Invalid schema"): Project Settings → API (Data API) → **Exposed schemas** → add `networking` → Save (keep the other apps' schemas too).
3. **Email code sign-in:** Authentication → Sign In / Providers → Email → enabled. Authentication → Emails → "Magic Link" template: make it show the code with `{{ .Token }}` (for example "Your sign-in code is {{ .Token }}"). The app signs in with the 6-digit code, not the link. Supabase's built-in mailer is rate-limited; for the event, configure custom SMTP in Supabase (not in this repo).
4. **Google provider:** Authentication → Sign In / Providers → Google → enable, paste the Google OAuth Client ID and Secret (see below).
5. **Redirect URLs:** Authentication → URL Configuration:
   - Site URL: `https://thinkbit-membership.netlify.app` (one shared Supabase project; set once)
   - Redirect URLs: `https://thinkbit-membership.netlify.app/**`, `https://thinkbit-networking.netlify.app/**`, `https://deploy-preview-*--thinkbit-membership.netlify.app/**`, `https://deploy-preview-*--thinkbit-networking.netlify.app/**`, `http://localhost:3000/**`, `http://localhost:3001/**`
6. **Become an organizer:** sign in once, then in the SQL Editor create an org owned by you:
   ```sql
   with org as (
     insert into networking.organizations (slug, name) values ('my-org', 'My Sample Org') returning id
   )
   insert into networking.org_roles (org_id, profile_id, role)
   select org.id, u.id, 'owner' from org, auth.users u where u.email = 'you@example.com';
   ```
   From the app, signed-in users can call `supabase.rpc("create_organization", { org_slug, org_name })` (NET-01 builds the UI).
7. **Platform admin (optional, read-only across orgs):**
   ```sql
   insert into networking.user_roles (user_id, role)
   select id, 'admin' from auth.users where email = 'you@example.com'
   on conflict (user_id) do update set role = excluded.role;
   ```
8. **Seed data (local only):** `npx supabase db reset` applies the migrations and `supabase/seed.sql` on a local stack (`npx supabase start`). Never run the seed against the shared project: it creates fake `auth.users`.

### Google Cloud OAuth client

Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID → *Web application*:
- Authorized redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`
- OAuth consent screen: User type **External** (attendees are not company staff), publishing status "In production" for the event, or add test users while it is in "Testing".

Copy the Client ID and Secret into the Supabase Google provider settings, not into this repo.

## How auth works

- `/login` offers **"Email me a sign-in code"** (Supabase `signInWithOtp` → the user types the 6-digit code → `verifyOtp`) and **"Continue with Google"**. Any email domain may sign in: attendees are external people. Inputs are validated with zod (`src/lib/auth/login-input.ts`).
- `/auth/callback` exchanges the Google OAuth code for a session.
- Being signed in gives access to nothing by itself: data access is decided by RLS. An attendee sees an event only after `join_event(code)` links their attendee row.
- `src/proxy.ts` refreshes the session on every request, redirects signed-out users to `/login`, returns a 403 page for `/admin/*` unless the user is a platform admin, and for `/organize/*` unless the user holds at least one org role. Layouts repeat the check (`requireRole("admin")`, `requireOrganizer()`).
- Server helpers in `src/lib/auth/session.ts`: `getCurrentUser()` (with `role` and `isOrganizer`), `requireUser()`, `requireRole("admin")`, `requireOrganizer()`.
- There are no public pages. If one is ever needed, it must read through a narrow SECURITY DEFINER RPC granted to `anon` and be added to `PUBLIC_ROUTES` in `src/lib/routes.ts`.

## Navigation and pages

Sidebar sections come from `src/config/navigation.ts`; each item names the module that builds it.

| Section | Pages (module) |
|---|---|
| Networking (everyone) | `/` My events (NET-02), `/profile` (NET-02, NET-03), `/directory` (NET-02), `/recommendations` (NET-04), `/requests` (NET-06), `/agenda` (NET-06), `/availability` (NET-05), `/messages` (NET-07), `/contacts` (NET-07), `/leads` (NET-08, sponsors and exhibitors) |
| Organize (any org role) | `/organize` dashboard (NET-08), `/organize/events` (NET-01), `/organize/attendees` (NET-01), `/organize/interests` (NET-03), `/organize/schedule` (NET-05), `/organize/matchmaking` (NET-04), `/organize/meetings` (NET-08), `/organize/leads` (NET-08), `/organize/reports` (NET-02) |
| Platform (platform admin) | `/admin` organizations overview, read-only (NET-01) |

Current event: a user can attend or manage several events. Pages agree on the cookie `nw_event` and `pickActiveEventId()` in `src/lib/active-event.ts` (validate against an RLS-filtered `events` query; never trust the cookie alone).

## Data model

All tables live in schema `networking` (migrations: `20261207000000_init_networking_schema.sql` for platform `user_roles`, `20261207010000_data_foundation.sql` for everything else). Types: `src/lib/supabase/types.ts`. **Every table has RLS enabled with explicit per-command policies; `anon` has no access to any table, view or function.**

**Tenancy.** `organizations` own `events` (`events.org_id`). Every event-scoped table carries `event_id` and points at other event-scoped rows with a **composite FK** `(event_id, x_id) → t (event_id, id)`, so a row can never reference a row of another event, and therefore never one of another organization. Organizer access is per org (`org_roles`); attendee access is per event (their joined `attendees` row).

| Table | Purpose |
|---|---|
| `organizations` | Tenant (event organizer): `slug`, `name`. Created with `create_organization()` |
| `profiles` | One per auth user (`id = auth.users.id`), auto-created on sign-up: `display_name`, `email`. Account-level only |
| `org_roles` | Org staff: `owner` (everything incl. owner roles), `admin` (org, staff, create/delete events), `staff` (run events). An org always keeps one owner |
| `user_roles` | Platform admins (`admin`), read-only across orgs. Missing row = `user` |
| `events` | `org_id`, `name`, `slug` (unique per org), `starts_on`/`ends_on`, `time_zone` (default `Asia/Manila`, validated), `venue`, `description`, `status` `draft`/`open`/`closed`, `join_code` (8 chars, unique, auto), `join_mode` `invite`/`open`, `settings` jsonb for later modules |
| `attendee_groups` | Per event: e.g. Buyer, Seller, Sponsor, Speaker |
| `group_rules` | Directional `from_group_id → to_group_id`: who may request meetings with whom. **No rules in an event = every pair allowed**; once a rule exists, only listed pairs, and attendees without a group cannot request or be requested |
| `attendees` | A person in one event: `user_id` (null until joined), `email` (unique per event, lowercased), `name`, `company`, `job_title`, `bio`, `photo_path`, `links` (`[{label,url}]`, max 10), `group_id`, `visibility` `everyone`/`matches`/`hidden`, `status` `invited`/`joined`/`removed`, `badge_code` (secret in the badge QR) |
| `tag_categories`, `tags` | Organizer-defined per event (e.g. Industry → Fintech) |
| `attendee_tags` | `(attendee, tag, kind)` with kind `interest` / `offer` / `seek` |
| `recommendation_actions` | `saved` / `skipped` per (attendee, other attendee). Private to the attendee |
| `matchmaking_settings` | NET-04-5: one optional row per event with the weight (0-5) of each match factor (`weight_shared_interest` 2, `weight_offer_meets_seek` 4, `weight_group_pair` 1 by default). Event attendees and organizers read, **owners and admins** write |
| `matchmaking_pins` | NET-04-5: `attendee_id` is featured to everyone in group `to_group_id`. Organizers read (attendees only see the result through `featured_people()`), **owners and admins** insert and delete |
| `meeting_windows` | Per event day: `day`, `start_at`, `end_at`, `slot_minutes` (5–240), `breaks` (`[{start_at,end_at}]`). `day` must equal the local date of `start_at` in the event time zone and lie within the event dates |
| `slots` | **Materialized** bookable slots, generated by `generate_slots(window_id)`. Exclusion constraint: slots of one event never overlap |
| `locations` | Tables/rooms; capacity is one meeting per slot. `reserved_group_id` (e.g. sponsor booths), `active`, `sort_order` |
| `availability_blocks` | Slots an attendee cannot meet in |
| `meeting_requests` | `from_attendee_id → to_attendee_id` for a `slot_id`, `message` (≤ 300), `status` `pending`/`accepted`/`declined`/`cancelled`/`expired`. One pending request per (from, to, slot). `reschedules_meeting_id` marks a request that proposes a new time for a meeting |
| `meetings` | `request_id` (null for organizer bookings), `slot_id`, `location_id`, `attendee_a`, `attendee_b`, `status` `scheduled`/`cancelled`/`held`/`no_show`, `booked_by_organizer` (NET-06-5; attendees cannot change it) |
| `request_limits` | NET-06-5: one optional row per event with `max_requests_per_day` and `max_pending_requests` per attendee (1-100, null = no limit). Event attendees and organizers read, **owners and admins** write; enforced by a trigger on `meeting_requests` (NW016, NW017) |
| `meeting_participants` | One row per (meeting, attendee), **written only by a trigger** on `meetings`; carries the per-attendee double-booking index |
| `messages` | Chat between two attendees; `read_at` for unread counts. Private to the two attendees |
| `contacts` | Owner's saved contacts, `note` private to the owner (unless the owner sets `note_shared`, NET-08-5: then it appears in their sponsor lead report), `source` `qr`/`meeting` |
| `meeting_feedback` | Per attendee per meeting: `useful`, `happened`, `note` |
| `attendee_blocks` | Blocker ↔ blocked never see each other, cannot request, message or save each other. The blocked person cannot see the block |
| `attendee_reports` | Reported profiles: `reason`, `details`, `status` `open`/`dismissed`/`actioned`, organizer review fields |
| `outbox` | Simulated email queue (`org_id`, optional `event_id`). **Nothing ever sends real email** |
| `audit_log` | Append-only actor/action/before/after log |

View **`attendee_directory`**: the way attendees read *other* attendees (id, event_id, name, company, job_title, bio, photo_path, links, group_id, joined_at). It applies `can_see_attendee()` for the caller and never exposes `email`, `user_id` or `badge_code`. The `attendees` table itself is readable only by the attendee (own row), organizers and platform admins. View **`directory_listing`** has the same columns but applies `can_list_attendee()`: the people directory and its search read it, so a `hidden` attendee is listed only for organizers and themself.

### Helper functions (SECURITY DEFINER, `search_path = ''`)

| Function | True when (always about the caller) |
|---|---|
| `is_admin()` | Platform admin |
| `has_org_role(org, roles[])` | Caller holds one of `roles` in `org` |
| `is_org_member(org)` | Caller holds any org role in `org` (attendees are not org members) |
| `can_manage_event(event)` | Owner/admin/staff of the event's org |
| `can_configure_event(event)` | Owner/admin of the event's org (event setup: groups and group rules; staff excluded, bug #90) |
| `my_attendee_id(event)` | Returns the caller's **joined** attendee id (null if invited/removed/none) |
| `is_event_attendee(event)` | Caller has joined the event |
| `is_my_attendee(attendee)` | That attendee row is the caller's own joined row |
| `can_see_attendee(attendee)` | Organizer of the event; self; or a joined attendee of the same event per visibility, unless a block exists either way. `everyone`: all; `matches`: attendees who match (group pair allowed either way AND a shared interest or an offer↔seek complement, the DB twin of `matchScore() > 0`) or who share a request/meeting; `hidden`: only those who share a request/meeting |
| `can_list_attendee(attendee)` | May the caller find this attendee in the directory and its search? As `can_see_attendee`, but a `hidden` attendee only for organizers and themself (not for people who share a request/meeting with them). Used by the `directory_listing` view |
| `can_request_meeting(from, to)` | `from` is the caller's row (or caller organizes the event), event `open`, both joined, no block, `group_rules` allow from→to, and `to` is visible to `from` |
| `has_accepted_meeting(a, b)` / `can_message(sender, recipient)` | A non-cancelled meeting exists between them (and, for `can_message`, no block) |

Internal helpers (`_group_pair_allowed`, `_is_blocked_between`, `_have_meeting_link`, `_is_match`, `_attendee_visible_to`) take arbitrary attendees and are **not** executable by clients.

### RPCs (`supabase.rpc(...)`, signed-in users only)

| Function | Does | Errors |
|---|---|---|
| `create_organization(org_slug, org_name)` | Creates an org; caller becomes owner. Returns org id | NW003 |
| `join_event(code)` | Links or creates the caller's attendee row (case-insensitive code). Rule: event must be `open`; already linked → returns that row; else an **invited row whose email equals the caller's confirmed email** is linked; else if `join_mode = 'open'` a new joined row is created; else NW007. Returns attendee id | NW003, NW005, NW006, NW007 |
| `generate_slots(window_id)` | Organizers: (re)generates a window's slots (same algorithm as `generateSlots()`); keeps slots that already have requests/meetings. At most 500 slots and 20 breaks per window (NET-05-3). Returns slot count | NW003, NW005, NW008, 23514 |
| `accept_meeting_request(request_id)` | Recipient only: locks the request, checks event open, rules, blocks and both attendees free (no meeting, no availability block), assigns a free location (reserved-for-their-group first, then `sort_order`, name) and creates the meeting; expires other pending requests of either attendee in that slot; queues a `meeting.accepted` outbox email, a `meeting.reminder` for both attendees and an audit row; a request with `reschedules_meeting_id` moves that meeting instead of creating one. Returns meeting id | NW001–NW006 |
| `request_meeting(p_to_attendee, p_slot, p_message?)` | Sends a meeting request as the caller (NET-06-1, see `docs/modules/NET-06.md`): message ≤ 300 characters, group rules, blocks, visibility and same-event checked. Returns the request id | NW001 (slot the recipient blocked, NET-05-2), NW003, NW005, NW006, NW016, NW017, 22023, 23505 |
| `decline_meeting_request(p_request)` | Recipient declines a pending request | NW003, NW004, NW005 |
| `cancel_meeting_request(p_request)` | Sender withdraws a pending request | NW003, NW004, NW005 |
| `cancel_meeting(p_meeting)` | Either attendee cancels a scheduled meeting; frees slot and table; queues `meeting.cancelled` for the other (NET-06-2) | NW003, NW004, NW005 |
| `propose_new_time(p_meeting, p_slot, p_message?)` | Either attendee asks for a new slot: a pending request linked by `reschedules_meeting_id`; accepting it moves the meeting (NET-06-2) | NW003–NW006, 22023, 23505 |
| `save_meeting_feedback(p_meeting, p_useful, p_note?)` | The caller rates their own meeting useful or not, with an optional note (trimmed, up to 1,000 characters); saving again replaces their answer. Only once the slot has ended and the meeting is not cancelled (NET-07-5, see `docs/modules/NET-07.md`). Returns the feedback id | NW003, NW004, NW018, 22023, 23514 |
| `set_meeting_happened(p_meeting, p_happened)` | Either attendee answers whether the meeting happened (same timing rules). Held if anyone says yes, no-show if answers exist and nobody says yes; an organizer's mark is never overwritten; changes are audited. Returns the meeting status (NET-07-5) | NW003, NW004, NW018, 22023 |
| `meeting_outcome_summary(p_event)` | Organizers (any role): counts only, meetings ended, held, no-show, not marked, and the useful / not useful split once at least 3 ratings exist. Never notes or names (NET-07-5) | NW003 |
| `organizer_book_meeting(p_attendee_a, p_attendee_b, p_slot)` | An organizer (any role) books a scheduled meeting for two joined attendees in a slot (NET-06-5): same double-booking and table rules as accepting a request, group rules do not apply, blocks do. Marks it `booked_by_organizer`, expires either attendee's pending requests in that slot, queues a `meeting.booked` outbox row for both and writes an `audit_log` row (`meeting.booked_by_organizer`). Returns meeting id | NW001, NW002, NW003, NW006 |
| `attendee_busy_slots(attendee)` | Slot ids where a visible attendee is busy (meeting or blocked availability), without saying why. For "pick a free slot" | – |
| `save_contact_by_badge(code, note?)` | Saves the attendee whose badge QR was scanned (same event, not blocked); upserts the note. Returns contact id | NW003, NW005 |
| `record_badge_failure()` | Records one wrong badge code for the caller; the app calls it after `save_contact_by_badge()` answers NW005. After 10 in 15 minutes `save_contact_by_badge()` answers NW015 (NET-07-3) | NW003 |
| `my_blocked_attendees(p_event)` | The caller's own Blocked list for an event (attendee id, name, company, title, when); empty for anyone who is not a joined attendee of it. Never returns an email | - |
| `recommendation_candidates(p_event)` | The people the caller may meet in an event (joined, visible, not blocked, groups may meet, something in common, not saved or skipped) with their tag ids per kind. The app scores and ranks them. See [Matchmaking (NET-04)](#matchmaking-net-04) | NW003 |
| `saved_people(p_event)` | The caller's saved people who may still be shown, with tag ids per kind | NW003 |
| `featured_people(p_event)` | The people the organizers pinned to the caller's group who may be shown to the caller (joined, not hidden, not blocked, visible, groups may meet, not saved or skipped). They need not match | NW003 |
| `preview_recommendation_candidates(p_event, p_attendee)` / `preview_featured_people(p_event, p_attendee)` | Organizers (any role): the lists `p_attendee` would be offered, without that attendee's private blocks, saves and skips | NW003, NW005 |
| `set_recommendation_action(p_event, p_other, p_action)` | The caller saves, skips, unsaves or unskips one person (`saved`, `skipped`, `unsaved`, `unskipped`). Unsave and unskip only delete the caller's own row of that kind | NW003, NW005, 22023 |
| `review_attendee_report(p_report, p_status, p_note?, p_remove_attendee?)` | Organizers only: sets an open report to `dismissed` or `actioned` with an optional note; with `actioned` it can also set the reported attendee to `removed`. Writes the audit log; nothing is sent to anyone | NW003, NW005, NW013, 22023 |
| `set_my_onboarding_answers(event, option_ids)` | Replaces the caller's onboarding answers; each chosen answer's tag becomes an interest, tags of answers no longer given are removed (NET-03-5, see `docs/modules/NET-03.md`) | NW003, NW005, NW010, NW020, NW021, 22004 |

### Error codes

RPCs and triggers raise SQLSTATE codes; supabase-js puts them in `error.code`. Map them with `errorMessage(error)` from `@/lib/domain/errors`.

| Code | Meaning |
|---|---|
| `NW001` | Slot taken: an attendee already has a scheduled meeting (or blocked availability) in that slot |
| `NW002` | No free location in that slot (all eligible tables/rooms are booked) |
| `NW003` | Not allowed (wrong person, group rule, block, attendee-only action) |
| `NW004` | Invalid state (request no longer pending; accepted only via the RPC; attendees can only cancel meetings) |
| `NW005` | Not found (join code, request, badge, window) |
| `NW006` | Event not open |
| `NW007` | Invite required (invite-only event, caller's email not invited) |
| `NW008` | Slot layout conflicts with slots that already have bookings |
| `NW012` | Too many join attempts: 10 failed joins in 15 minutes (NET-01-3, see `docs/modules/NET-01.md`) |
| `NW013` | The report was already reviewed (dismissed or actioned) |
| `NW014` | Too many messages: an attendee sent 20 messages in the last minute (NET-07-3, see `docs/modules/NET-07.md`) |
| `NW015` | Too many wrong badge codes: 10 in 15 minutes, then every code is refused for a while (NET-07-3) |
| `NW016` | Daily request limit reached: the attendee already sent the organizer's limit of meeting requests today, in the event's time zone (NET-06-5) |
| `NW017` | Pending request limit reached: the attendee already has the organizer's limit of requests waiting for an answer (NET-06-5) |
| `NW018` | The meeting has not ended yet: feedback and "did it happen?" open when its time slot is over (NET-07-5) |
| `NW019` | The group still has invited or joined attendees, so it cannot be deleted; move them first (NET-03-3) |
| `NW020` | The attendee has a scheduled meeting in that slot, so they cannot block it; cancel the meeting first (NET-05-2) |
| `NW021` | Two answers to a single-choice onboarding question (NET-03-5) |
| `NW022` | A required onboarding question has no answer (NET-03-5) |

Plain Postgres codes you will also see: `42501` (RLS/privilege or a guard trigger), `23505` (unique, e.g. a lost double-booking race), `23503` (composite FK, e.g. cross-event reference), `23P01` (overlapping slots), `23514` (check).

### No double-booking: how the database guarantees it

1. **Slots never overlap within an event**: `slots_no_overlap` exclusion constraint `(event_id =, tstzrange(starts_at, ends_at) &&)` (btree_gist). So "same slot" means "same time".
2. **One scheduled meeting per location per slot**: unique partial index `meetings_location_slot_key (slot_id, location_id) where status = 'scheduled'`.
3. **One scheduled meeting per attendee per slot**: a trigger writes both attendees to `meeting_participants`; unique partial index `meeting_participants_attendee_slot_key (slot_id, attendee_id) where status = 'scheduled'`. (A single index on `meetings` can't cover `attendee_a` and `attendee_b` together.)
4. `accept_meeting_request()` checks first for clear errors, locks the request (`for update`) and candidate locations (`for update skip locked`), and if a concurrent transaction wins a race the unique index fires: a location clash retries the next location (then NW002), an attendee clash becomes NW001.

Cancelling a meeting (status `cancelled`) frees both the slot and the location. Organizer bookings (`insert into meetings`) and moves hit the same indexes.

### Who can do what (RLS)

- **anon**: nothing (no grants on any table, view or function).
- **Organizers** (`can_manage_event`): read/write their org's events and all event-scoped config, attendees (with emails), requests, meetings, reports, blocks (not meeting feedback: they read only totals, from `meeting_outcome_summary()` and the feedback CSV export, NET-07-5); owner/admin manage `org_roles`, create/delete events, read `outbox`/`audit_log`, and change groups and group rules (`can_configure_event`; staff read them and assign attendees to groups). They **cannot** read messages, contacts or saved/skipped lists.
- **Attendees**: read their event's config (groups, rules, tags, windows, slots, locations); read others only through `attendee_directory`; edit only their own profile columns (`name, company, job_title, bio, photo_path, links, visibility`; a trigger rejects the rest); manage their own tags, availability, saved/skipped, blocks, reports; see only requests/meetings/messages/contacts they are part of. Requests are inserted with RLS (`can_request_meeting`); recipients decline, senders cancel (trigger-enforced transitions); acceptance only via `accept_meeting_request()`. Meetings: participants may only cancel.
- **Platform admin** (`is_admin`): read-only on org data; no access to private messages/contacts.
- **Nobody crosses orgs**: every policy goes through the helpers above, and composite FKs stop cross-event references even for organizers.

### Seed data (local only)

`supabase/seed.sql` holds **fake** data only (fixed ids listed at the top): 2 orgs (`Sample Events PH`, `Other Sample Org`), 4 organizer/admin accounts, event 1 "Sample Business Expo 2026" (open, join code `EXPO2026`, invite-only) with 4 groups + rules, 2 tag categories with 10 tags, 12 attendees (`attendeeNN@example.ph`; 10 joined, 2 invited; one `matches`-only, one `hidden`, one block), 2 meeting windows (17 slots incl. a break), 5 locations (one sponsor booth), 5 requests (2 accepted through the real RPC → 2 meetings), 3 messages, a contact, saved/skipped, a report and outbox rows; event 2 "Sample Tech Summit 2027" (draft, other org) with 2 invites.

### Profiles & directory (NET-02)

Attendee profiles and a searchable people directory. Every screen works at 375 px (phones) and 1440 px, by keyboard, and passes axe (no critical or serious issues). Details per stage: [docs/modules/NET-02.md](docs/modules/NET-02.md).

**Joining**
- `/` (My events) has a join-code form, and `/join/<code>` is the invite link: a button confirms, opening the link never joins by itself. Both call `join_event()`; joining twice returns the same attendee. Joining sets the `nw_event` cookie to that event and opens the profile. Invite-only events (`join_mode = invite`) accept only people whose email is on the invite list.
- Someone who has joined several events picks the current one on `/` or with the switcher on `/profile`; the profile, directory and every other page then show that event. Server actions: `src/app/(app)/event-actions.ts` (`joinEvent`, `switchEvent`).

**Profile (`/profile`)**
- Display name (required), job title, company, a bio of up to 500 characters (the counter shows how many are left) and up to 10 links. Only `http(s)` links are kept; scripts and markup in text show as plain text. Validation runs on the server with zod: `src/lib/domain/profile-input.ts` (`parseProfileInput`, `checkPhoto`, `joinCodeSchema`). After a failed save the focus moves to the first field with an error.
- **Photo:** PNG, JPG or WebP up to 2 MB. Choosing a file shows a preview before anything is uploaded, the button shows "Uploading…" while it runs, and problems are explained in plain words (too large with the size, wrong type). The server checks the real file header (not the extension) and the size again. Without a photo, or if the image cannot be loaded, people see initials. Photos are stored in the private bucket `profile-photos` (`<event_id>/<attendee_id>/<uuid>.<ext>`, signed URLs); policies use `can_write_profile_photo` / `can_read_profile_photo` (`supabase/tests/profile_photos.test.sql`). Server Actions accept bodies up to 3 MB (`next.config.ts`).
- **Completeness meter:** a percentage bar plus the names of what is still missing. It scores six equal items (name, job title, company, a bio of at least 20 characters, a photo, a link); the two tag items (interests, offer/seek) are not scored here: they are picked in the "Interests & intents" section further down the page. Logic: `profileCompleteness()` in `src/lib/domain/profile.ts`.

**Directory (`/directory`) and profiles (`/directory/<id>`)**
- Lists the people of the current event from the `directory_listing` view (like `attendee_directory`, but hidden people are left out for everyone but organizers) (name, title, company, group, tags, photo; never an email or badge code). At 375 px it shows one card per row, a search box and a **Filters** button that opens a sheet; at 1440 px the search and filters sit in a column beside a grid of cards.
- Search (name, company, title; every word must match, accents and case ignored) and the company, group, tag and "tag as" filters combine with AND, live in the URL (`?q=&company=&group=&tag=&kind=&page=`) and can be shared. "Clear filters" restores the list. When nothing matches, the page says "No one matches these filters" with a Clear filters button; an empty event says to check back and complete your own profile. Logic: `src/lib/domain/directory.ts`; reads: `src/lib/attendee/directory.ts`.
- A profile page shows bio, links, group and tags, and a **Request meeting** button when `can_request_meeting()` allows it (group rules, blocks, event open). An id from another event, a hidden attendee or an unknown id is a plain 404.

**Visibility**
- On `/profile` ("Who can see my profile"): `everyone`, `matches` (only people the rules say you match with) or `hidden`. It is applied by the database (`can_see_attendee`), so the directory, tags, photos and profile pages all follow it. Organizers always see everyone. People who already share a meeting request or meeting with you still see you on that request, meeting or chat (and can open your profile from it), but when you are `hidden` they no longer find you in the directory or search. People who were removed from the event leave the directory.
- Event A never sees event B: every query goes through `attendee_directory` or an RLS policy; the `attendees` table is read only for your own row (`src/lib/attendee/data-access.test.ts` enforces this).

**Blocking and reporting (NET-02-5)**
- On someone's profile (`/directory/<id>`), a **Safety** card has **Block** and **Report** (each opens a dialog). Blocking is a two-way wall enforced by the database (`_is_blocked_between`): you and the blocked person disappear from each other's directory, tags and recommendations (`attendee_directory` / `can_see_attendee`), and neither can request a meeting (`can_request_meeting`), accept one, message (`can_message`) or save the other's badge. The blocked person is not told and cannot see that a block exists.
- **Blocked list** (`/profile/blocked`, linked from `/profile`): who you blocked in the current event, with an **Unblock** button for each; unblocking brings both people back at once. The list comes from `my_blocked_attendees()` because a blocker cannot see the person in the directory any more. Server actions: `src/app/(app)/directory/[id]/actions.ts` (`blockPerson`, `unblockPerson`, `reportPerson`).
- **Report a profile:** pick a reason (spam, inappropriate, harassment, fake profile, other; required) and add an optional note (up to 500 characters). Only the organizers see it: attendees (the reporter and the reported person included) cannot read `attendee_reports`, nothing is queued or written for the reported person, and one open report per reporter and person is allowed (a second one says so). Reasons, limits and validation: `src/lib/domain/reports.ts`.
- **Organizer review queue** (`/organize/reports`, organizers only, per event): open reports newest first, with the reported person, the reporter, reason, note and date; filter Open / Dismissed / Actioned / All. Each open report has an optional organizer note, **Dismiss** and **Mark actioned**; "Also remove <name> from the event" is available only with Mark actioned and sets the person to `removed` (they leave the directory and lose attendee access) in the same transaction as the status change. Every review is written to `audit_log` (`report.dismissed` / `report.actioned`). A report that is already reviewed raises `NW013`. Migration `20261210075739_block_report_review.sql` (reports readable by organizers and platform admins only, one open report per pair, the two functions above); tests `supabase/tests/block_report.test.sql`, `e2e/block-report.spec.ts` and `e2e/a11y-safety.spec.ts`.

**Tests:** unit tests in `src/lib/domain` and `src/components`, SQL tests `supabase/tests/{profiles,profile_photos,directory,profiles_security,block_report}.test.sql`, and Playwright tests in `e2e/` (`npm run test:e2e`, needs the local stack; the axe spec needs `AXE_CORE_PATH`, see `docs/modules/NET-02.md`).

### Meeting requests (NET-06)

Attendees ask each other for a 1:1 meeting at a free time; accepting books the time and a table, and the database guarantees nobody is double-booked. Times are shown in the event's time zone with a 12-hour clock ("1:00–1:20 PM"). Screens, functions and tests per stage: [docs/modules/NET-06.md](docs/modules/NET-06.md).

**Requests** (`/requests`)
- **Request meeting** on someone's profile or in Saved people opens the **request dialog** (`/requests?to=<attendee id>`): the times that are free for both of you, grouped by day, and an optional message (up to 300 characters, with a counter). A time is free when neither of you has a meeting or a blocked slot then, you have not already asked this person for it, and it has not started. **Send request** stays disabled until a time is picked. When the group rules, a block, the person's visibility or a closed event rule the pair out, the dialog says the person is not available instead.
- Sending calls `request_meeting()`; the sender is always the signed-in attendee. Asking the same person for the same time twice is refused (`23505`). A request shows as **Pending** to both people until it is answered.
- **Inbox** (requests you received, pending first) and **Sent**, with status filters (All, Pending, Accepted, Declined, Cancelled, Expired; `?status=`). The sender can **Cancel request** while it is pending. A pending request whose time has passed shows as **Expired** and can no longer be answered.

**Accept and decline**
- Only the recipient answers. **Accept** goes through `accept_meeting_request()` only: it books the time and assigns a free table automatically (a table reserved for either person's group first, then the organizer's table order; nobody picks or changes the table), and expires the other pending requests that involve either person at that time. **Decline** closes the request (`decline_meeting_request()`).
- Errors are shown in plain words: `NW001` one of you is already busy then, `NW002` no table is free then, `NW003` not allowed, `NW004` already answered, cancelled or expired.
- While an answer runs, both buttons are disabled and the one used shows a spinner with "Accepting…" or "Declining…"; a double click sends one answer.
- Accepting queues a `meeting.accepted` row and a `meeting.reminder` row for each attendee in the outbox. Nothing is ever sent.

**Agenda, cancel and reschedule** (`/agenda`)
- **My agenda** lists your scheduled meetings by day. Each one leads with the start time and the table in large type ("9:15 AM · Table 4"), then the time range and length ("9:15–9:30 AM · 15 min") and the other person.
- **Cancel** (asks first; cannot be undone): either attendee can cancel a scheduled meeting (`cancel_meeting()`). The time and the table are free again, the other person sees it under **Cancelled** and gets a `meeting.cancelled` outbox row, and pending new-time proposals for it are cancelled.
- **Propose new time** (`/agenda/<meeting id>/reschedule`, `propose_new_time()`): either attendee picks another time that is free for both. This sends the other person a pending request marked **New time**; the meeting moves only when they accept (same checks as any accept, and it keeps its table when that table is free at the new time). A newer proposal from the same person replaces their older one; the other person can accept, decline or propose another time.

**No double-booking** (the database decides, see "No double-booking: how the database guarantees it" above)
- One scheduled meeting per attendee per time (`meeting_participants_attendee_slot_key`) and one per table per time (`meetings_location_slot_key`); slots of an event never overlap. Cancelled meetings free both.
- Accepts for the same time run one at a time (a per-slot lock): the second one gets `NW001` or `NW002`, never a deadlock. Organizer bookings and moved meetings hit the same unique indexes.
- The app only offers free times as a convenience; it never relies on "check, then insert".

**Request limits and organizer booking (NET-06-5, stretch)**
- **Request limits** (`/organize/meetings/limits`, button "Request limits" on `/organize/meetings`): per event, the organizer sets **requests per attendee per day** (calendar day in the event's time zone; cancelled and declined requests still count) and **pending requests at once** (requests waiting for an answer; a request for a time that is over no longer counts). Each is a whole number from 1 to 100; a blank box means no limit. Owners and admins edit; staff see the values. Saving writes an `audit_log` row (`request_limits.updated`).
- **Enforced in the database**, not only in the app: a trigger on `meeting_requests` refuses a new request over a limit with `NW016` (daily) or `NW017` (pending), whether it comes from `request_meeting()` or a direct insert through the API. Proposing a new time for an existing meeting is never limited and never counted. Two requests of one attendee at the same moment cannot both pass (a per-attendee lock). The request form tells the attendee which limit they hit, with its number ("You have reached the limit of 5 requests per day for this event. Try again tomorrow.").
- **Organizer booking** (`/organize/meetings/book`, button "Book a meeting" on `/organize/meetings`): an organizer of any role picks two attendees and a slot that is not over; `organizer_book_meeting()` books it. It follows the same double-booking rules as accepting a request (`NW001` when one of them is busy or marked the slot unavailable) and assigns the table the same way (`NW002` when none is free). Group rules do not apply (the organizer decides who should meet); a block between the two does (`NW003`), and so does a closed event (`NW006`). Either attendee's pending requests for that slot expire.
- Both attendees get a `meeting.booked` outbox row and see the meeting on `/agenda` marked **Booked by organizer** (the organizer's meetings table shows the same label). Every booking writes an `audit_log` row (`meeting.booked_by_organizer`) naming the organizer. Attendees can cancel an organizer-booked meeting like any other, and cannot change the "booked by organizer" mark.
- axe reports no critical or serious issues on the limit settings and the booking form (see `docs/modules/NET-06.md`, Stage 5).

**Phones, keyboards and screen readers (NET-06-4)**
- axe reports no critical or serious issues on the request dialog, the Inbox and Sent lists, the agenda and the cancel dialog, light and dark, at 375 px and 1440 px.
- At 375 px the request dialog fits the screen: its title, message and buttons stay in place and the times scroll inside it. Buttons and times are at least 44 px tall on a phone.
- The dialog opens with focus on itself (its title is read first); Tab and the arrow keys pick a time; Escape or Cancel closes it and puts focus on the page title. After any action, focus moves to the result message.

Tests: `supabase/tests/{meeting_requests,meeting_complete,meeting_requests_security,request_limits}.test.sql`, `supabase/tests/concurrency.sh`, unit tests in `src/lib/domain`, `src/lib/meetings` and `src/components/{requests,agenda,meetings}`, and `e2e/meeting-requests.spec.ts`, `e2e/meeting-requests-polish.spec.ts` plus `e2e/meeting-requests-stretch.spec.ts` (`npm run test:e2e`, needs the local stack).

### Messaging & contacts (NET-07)

Attendees chat once a meeting between them is accepted, and save each other as contacts by scanning a badge QR or by holding a meeting. Screens, functions and tests per stage: [docs/modules/NET-07.md](docs/modules/NET-07.md).

**When chat opens** (`/messages`, `/messages/<attendee id>`)
- Two attendees can message each other once they share a meeting that is **not cancelled** (accepted and scheduled, held or no-show) and neither blocked the other (`can_message()`). Their profile then shows a **Message** button; before that it says "You can message <name> once your meeting is accepted."
- Cancelling the only meeting closes the conversation: the history stays readable, the message box is replaced by "This conversation is closed…", and the Messages list marks it **Closed**. A new meeting opens it again.
- Messages are plain text, 1 to 1,000 characters (markup is shown as typed), sent with `send_message()`; the sender always comes from the session. At most 20 messages a minute per attendee (`NW014`). Only the two people read a thread; organizers and platform admins cannot.
- New messages arrive by polling every 3 seconds while the conversation is open (within 5 seconds); Supabase Realtime is not used.

**Unread counts**
- The Messages list shows each conversation, newest message first, with the last message ("You: " for your own) and an unread badge (`99+` beyond 99); the line under the page title shows the total ("2 unread messages"). The list refreshes itself every 5 seconds.
- Opening a conversation marks what the other person sent as read; "Read" then shows under your messages they opened.

**QR contacts** (`/contacts/badge`, `/contacts/add`)
- **My badge** shows a QR code of a link, `<site>/contacts/add?code=<badge code>`, and the 32-character badge code printed under it in groups of four. Another attendee scans it with their phone's camera, which opens **Add contact** with the code filled in; **nothing is saved until they press Save contact**. The code can also be typed or pasted (with or without the spaces), or the whole link.
- Saving the same badge twice changes nothing. Your own badge, or someone who blocked you (either way), answers "You cannot save this badge as a contact…" without saying which (`NW003`). After 10 wrong codes in 15 minutes every code is refused for a while (`NW015`).
- When a meeting is marked held, both people are saved as each other's contact automatically ("Met in a meeting").

**Private notes** (`/contacts`)
- **My contacts** lists the people you saved, with a source badge (Scanned badge / Met in a meeting), their links and a **private note** edited in place (up to 2,000 characters, plain text; empty clears it). Only you can read your notes: not the saved person, other attendees, organizers or platform admins. The one exception is a sponsor who chooses to share a note in their sponsor lead report (NET-08-5).

**vCards**
- **Download vCard** (**vCard** on a phone) on a contact gives a vCard 3.0 file (name, company, title and their http(s) links) that phones add to the address book. It never contains an email address or your note, and only works for people in your own contact list (otherwise 404; 401 signed out).

**Phones, keyboards and screen readers (NET-07-4)**
- axe reports no critical or serious issues on Messages, a conversation, My contacts (also with the note editor open), My badge and Add contact (also with an error), light and dark, at 375 px and 1440 px.
- At 375 px the message box and **Send** (beside it, 44 px tall) stay on screen when the keyboard opens: the box sticks to the bottom of the screen, the conversation page asks Chrome on Android to shrink the page above the keyboard (`interactive-widget=resizes-content`), Safari on iOS lifts the box by the covered part, and the page scrolls so the messages end just above the box.
- The badge QR is at least 300 CSS px wide on a 375 px phone (about 5 cm), 320 px on larger screens, so a phone camera reads it from about 50 cm; the badge code is printed right under it in large type.
- New messages are announced by one polite status region ("Sample Attendee 02: See you at Table 4"; "Message sent." after sending). Focus never moves for them, and a draft being typed is kept. After Send, focus goes back to the message box.
- Each conversation in the list has one clear name ("Sample Attendee 02, 1 unread message, open conversation"). After saving or cancelling a note, focus goes back to its Edit note button and "Note saved." is announced; after saving a contact, focus moves to the "Contact saved" message. Buttons are at least 44 px tall on a phone.

**Meeting feedback (NET-07-5)** (`/agenda`, "Past meetings"; organizers: `/organize`, "Meeting outcomes and feedback")
- **When it opens.** After a meeting's time slot ends, it moves from "Upcoming" to **Past meetings** on both attendees' agendas. Until then the card says when feedback opens (`NW018` if called early). Cancelled meetings take no feedback (`NW004`).
- **Feedback.** Each attendee answers "Was your meeting with <name> useful?" (**Useful** / **Not useful**) and may add a note of up to 1,000 characters (plain text, markup is shown as typed). **Save feedback** can be pressed again to change the answer; the saved answer and note are shown back. `save_meeting_feedback()`.
- **Did it happen?** Either attendee presses **Yes, it happened** or **No, it did not happen** (`set_meeting_happened()`). The meeting becomes *Held* if anyone says yes, *No-show* if there are answers and nobody says yes, and stays *Scheduled* until someone answers. If an organizer already marked it (NET-08), the organizer's mark stands; each change is audited (`meeting.held` / `meeting.no_show`, source `attendee`). A held meeting adds both people as each other's contact, as before.
- **Who sees what.** The raw feedback row (answer, note, "happened") is readable only by the attendee who wrote it: one SELECT policy on `meeting_feedback` (`is_my_attendee`), no write policies, and insert/update/delete are revoked, so writes only go through the functions above. Organizers, staff and platform admins cannot read rows. Organizers see **totals** on `/organize`: meetings ended, held, no-show, not marked yet, and "Rated useful" (the useful / not useful split stays hidden until there are 3 ratings). Never notes or names. With few raters the split is still coarse: someone who already knows the other raters' answers could work out the last one.
- **Feedback CSV export.** The owner/admin export from NET-08-3 (`export_feedback()`) gives totals per day only (meetings ended, held, no-show, not marked, ratings given): no rater, email, note or useful / not useful split.
- axe reports no critical or serious issues on the feedback form (also with its inline error) and the meeting-happened control, light and dark, at 375 px and 1440 px.

Tests (NET-07-5): `supabase/tests/meeting_feedback.test.sql` (who can write and read feedback, timing, validation, outcome rules, aggregate, aggregate-only export), `src/lib/domain/meeting-feedback.test.ts`, `src/app/(app)/agenda/feedback-actions.test.ts`, `src/components/feedback/feedback.test.tsx` and `e2e/meeting-feedback-accessibility.spec.ts`.

Tests: `supabase/tests/{messaging,contacts,messaging_contacts_security}.test.sql`, unit tests in `src/lib/domain` (`messages`, `contacts`, `vcard`), `src/lib/keyboard-inset.test.ts` and `src/components/{messages,contacts}`, and `e2e/messaging.spec.ts` plus `e2e/messaging-contacts-polish.spec.ts` (`npm run test:e2e`, needs the local stack).

### Slots & locations (NET-05)

Organizer rules for meeting windows and locations (`/organize/schedule`): see [docs/modules/NET-05.md](docs/modules/NET-05.md).

When and where meetings can happen. Organizers set meeting windows and locations on **`/organize/schedule`** (with the event picker; a summary shows slots, active locations and meeting capacity); attendees block the times they cannot meet on **`/availability`**. All times are stored as `timestamptz` and shown in the event's time zone (default Asia/Manila).

**Meeting windows**
- A window is one event day, a start and an end time (`HH:mm`, local) and a slot length of **10–60 minutes that divides the window evenly**. The form previews the slots ("12 slots: 09:00–09:15 … 11:45–12:00"), lists the slot lengths that would fit, and checks overlaps before saving.
- Windows of one event never overlap (**NW008**; touching windows like 12:00/12:00 are fine). A window with meetings or meeting requests is **locked**: its times cannot change and it cannot be deleted (**NW004**) until they are cancelled or moved.
- Saved with `save_meeting_window()` (create or update, then slot generation, in one transaction). Server actions: `src/app/(app)/organize/schedule/actions.ts`, each one `requireOrganizer()` + zod (`meetingWindowInput`) first.

**Slot generation**
- `generate_slots(window_id)` (mirrored by `generateSlots()` in `src/lib/domain/slots.ts`) cuts a window into slots of its length, skips breaks and drops a tail shorter than one slot. Regenerating keeps slots that already have requests or meetings.
- At most **500 slots and 20 breaks per window** (23514); slots are written only by `generate_slots()` (no direct inserts or moves through the API).

**Locations**
- Tables or rooms, each hosting **one meeting per slot**; an accepted meeting gets a free active location automatically. Names are unique per event (case-insensitive, up to 100 characters). A location can be renamed, deactivated (no new meetings) and activated again; one that hosted meetings cannot be deleted, deactivate it instead. A location can be reserved for an attendee group (e.g. sponsor booths): only meetings with someone in that group get it.

**Attendee availability (`/availability`)**
- A day view of the current event's slots, one day at a time (`?day=YYYY-MM-DD`). Each slot is **Open** (button **Block**), **Blocked** (button **Make available**) or **Meeting** (cancel it in the agenda first), shown by a word and an icon, never by colour alone; slots that have started show **Over**.
- Nobody can request a blocked slot (**NW001**, the same answer as "has a meeting"), and blocking a slot expires pending requests for it. Others never see why a slot is not free: they only get slot ids from `attendee_busy_slots()`.

**Breaks, reserved locations and the table plan (NET-05-5)**
- **Breaks:** the window form has **Add break** (e.g. 10:30–10:45); no slots are generated during a break. Breaks lie inside the window, do not overlap and leave at least one slot (at most 20). Saved by `save_meeting_window(…, p_breaks)` with the window; a window with bookings keeps its breaks (NW004).
- **Reserved locations:** **Reserved for** / **Reserve** on a location picks an attendee group (e.g. Sponsor for sponsor booths). Meetings with someone in that group use it first; other meetings never get it; when it is taken the group falls back to unreserved tables.
- **Table plan (`/organize/schedule/plan`):** one day at a time, every slot with each location and its meeting (names and companies, never emails); **Hide free tables**; **Print table plan** prints on A4 portrait with every column on the page.
- Details and tests: [docs/modules/NET-05.md](docs/modules/NET-05.md#stretch-net-05-5).

**Accessibility (NET-05-4)**
- axe reports no critical or serious issues on the schedule editor, the locations list and the availability day view at 375 px and 1440 px (`e2e/slots-locations-accessibility.spec.ts`). At 375 px the day view is a vertical list of slots.
- Every window and location field has a visible label; form errors are tied to the fields they are about. Blocking and unblocking a slot works by keyboard and keeps the focus on the slot's button; the window and rename forms take the focus when they open and give it back when they close (Escape closes them).

Tests: SQL `supabase/tests/{slots_locations,availability,slots_locations_security}.test.sql`; unit tests in `src/lib/domain` (`schedule`, `slots`, `slot-generation`, `availability`), `src/components/{schedule,availability}` and the two `actions.test.ts`; Playwright `e2e/availability.spec.ts` and `e2e/slots-locations-accessibility.spec.ts` (`npm run test:e2e`, needs the local stack).
NET-05-5 adds `supabase/tests/slots_locations_stretch.test.sql`, `src/lib/domain/schedule-breaks.test.ts`, `src/app/(app)/organize/schedule/actions-stretch.test.ts`, `src/components/schedule/{schedule-stretch,table-plan}.test.tsx` and `e2e/slots-locations-stretch.spec.ts`.

## Testing the database

`supabase/tests/rls_test.sql` proves the RLS and RPC rules (107 checks: anon denied, cross-org isolation, hidden/matches/blocked visibility, group rules, `accept_meeting_request` incl. NW001/NW002/NW003/NW004/NW006, raw double-booking constraints, message gating, contacts, `join_event`, function-written tables). It runs on plain Postgres 16 with `supabase/tests/support/auth_stub.sql` (roles `anon`/`authenticated`/`service_role`, `auth.users`, `auth.uid()` reading `request.jwt.claim.sub`). **Never run the stub on Supabase.**

```bash
# throwaway cluster (as a non-root user, e.g. postgres)
initdb -D /var/tmp/pgnet/data -A trust -U postgres
pg_ctl -D /var/tmp/pgnet/data -o "-p 55432 -k /var/tmp/pgnet -c listen_addresses=" -l /var/tmp/pgnet/pg.log start
PGHOST=/var/tmp/pgnet PGPORT=55432 PGUSER=postgres bash supabase/tests/run.sh
```

Add a section to `rls_test.sql` for every new table or policy (`tests.login(uuid)`, `tests.ok(bool, text)`, `tests.throws(sql, sqlstate, text)`).

## Domain helpers (`src/lib/domain`, pure, unit-tested)

| File | Exports |
|---|---|
| `matching.ts` | `matchScore(a, b, rules, weights?)` → `{ score, reasons[] }` (shared interests, offer↔seek both ways, group-pair bonus; 0 when the group rules forbid both directions), `isGroupPairAllowed`, `canMeet`, `rankRecommendations`, `describeReason`, `DEFAULT_MATCH_WEIGHTS` |
| `recommendations.ts` | `buildRecommendations(me, candidateRows, rules, tagName)` (top 20 with plain-words reasons), `buildSavedList`, `recommendationParamsSchema`, `recommendationActionSchema`, `rpcAction`; see [docs/modules/NET-04.md](docs/modules/NET-04.md). `matching.ts` also exports `scoreMatch` (alias `matchScore`) |
| `matchmaking-settings.ts` | Organizer weights (0-5, one step = 5 points, defaults 2 / 4 / 1): `weightsToPoints`, `readWeights`, `DEFAULT_ORGANIZER_WEIGHTS`, zod inputs for weights, pins and the preview. `recommendations.ts` adds `buildFeaturedList` and `buildRecommendationsWithFeatured` |
| `slots.ts` | `generateSlots(window)` (mirror of `generate_slots`), `overlaps`, `findConflicts`, `isBusy`, `zonedTimeToUtc(day, time, tz = "Asia/Manila")`, `localDay`, `formatLocalTime`, `formatSlotLabel` |
| `profile.ts` | `profileCompleteness(profile)` → `{ percent, items, missing }` (8 equal items), `isProfileComplete` |
| `errors.ts` | `NETWORKING_ERRORS`, `errorMessage(error)` |

## Interests & intents (NET-03)

What people offer and look for, and who may meet whom. Organizers define the vocabulary (tag categories and tags), the groups with their meeting rules and optional onboarding questions; attendees pick tags (or get them from their answers) and the database enforces the rules. Per-stage details, tests and the security review: [docs/modules/NET-03.md](docs/modules/NET-03.md).

### Screens

| Screen | Who | What |
|---|---|---|
| `/organize/interests` ("Tags") | any org role of the event | Tag categories and tags |
| `/organize/interests/groups` ("Groups & rules") | any org role of the event | Attendee groups, the who-may-request-whom grid, assigning attendees |
| `/organize/interests/questions` ("Onboarding questions") | any org role of the event | Questions attendees answer after joining; each answer maps to a tag (NET-03-5) |
| `/onboarding` ("A few questions") | a joined attendee | The organizer's questions, shown after joining and before recommendations (NET-03-5) |
| `/profile` ("Interests & intents") | a joined attendee | The tag picker and the chips showing what is on the profile; "Your answers" to change the onboarding answers |
| `/directory`, `/directory/[id]` | a joined attendee | Filter people by tag and kind; each card and profile shows the person's tags |

### Tag categories and tags (organizers)

- Create **tag categories** (for example Industry, Topic) and **tags** inside them; rename, reorder (up/down) and archive or restore tags; rename and reorder categories. Names are trimmed, limited to 100 characters and unique within the event (case-insensitive): unique index `tags_event_name_key (event_id, lower(name))`, `tag_categories_event_name_key` for categories.
- **Archiving** sets `tags.archived_at`. Archived tags stay on the profiles that already have them (shown struck through with "Archived"), but nobody can pick them again (`NW009`).
- Every change is confirmed with a toast ("Fintech moved up.", "Tag archived. ..."), and after Rename, Save or Cancel the keyboard focus returns to the Rename button.

### Interests, offers and seeks (attendees)

- A tag is picked as an **interest** (a topic you care about), an **offer** (what you can provide) or a **seek** (what you look for; the screens say "Looking for"). One tag can be an interest and an offer, or an interest and a seek, but not an offer and a seek at once (`NW011`). At most 10 tags per kind (`NW010`).
- Saving calls `set_my_tags(event, interest_ids, offer_ids, seek_ids)`, which replaces the caller's tags in one transaction (kept tags stay, even archived ones; errors `NW003`, `NW005`, `NW009`, `NW010`, `NW011`). The rules run in the trigger `attendee_tags_rules` (every insert, RPC or direct), mirrored in `src/lib/domain/tags.ts` (`toggleTag`, `pickProblem`, `checkTagSelection`, `tagPickMessage`) and validated with zod in `src/lib/domain/tag-input.ts`.
- **One set of words and icons per kind** (`TAG_KIND_LABELS` in `tags.ts`, icons in `src/components/interests/tag-kind.tsx`). The kinds never differ by colour alone:

  | Kind | Picker heading | Lists about anyone (cards, profiles, directory filter) | Icon | Screen reader hears |
  |---|---|---|---|---|
  | interest | Interests | Interests | lightbulb | "Fintech, interest" |
  | offer | I offer | Offers | gift | "Fintech, offer" |
  | seek | I'm looking for | Looking for | magnifying glass | "Fintech, looking for" |

- **The tag picker is keyboard and screen-reader friendly.** Each tag is a toggle button (`aria-pressed`) named with its kind, and with its state when it cannot be picked ("Logistics, offer (already in I'm looking for)", "... (archived)"); Tab moves between tags, Space or Enter picks or removes; a polite live region says "Fintech added to your interests. 2 of 10 picked."; the "3/10 picked" counter and the "unsaved changes" line are read too. Tags are 44 px tall on a phone and wrap, so the page never scrolls sideways.
- **Directory** (`/directory`): filter people by tag and kind (`?tag=<id>&kind=interest|offer|seek`); each card shows the person's tags in rows labelled "Interests", "Offers" and "Looking for" with the kind's icon. Tags of others are read with RLS (`can_see_attendee`), people through `attendee_directory`.

### Attendee groups and group rules (organizers)

- **Groups** (for example Buyer, Seller, Sponsor, Speaker): add, rename, reorder and delete; each attendee is in at most one group, set on the same page ("Assign attendees"). A group that still has invited or joined attendees cannot be deleted (`NW019`): move them first.
- **Group rules** are directional: a rule says that members of *from* may request a meeting with members of *to*. No rules in an event means everyone may meet; once there is one, only listed pairs may, and people without a group can neither send nor receive requests (`NW003`). The seed has buyer <-> seller, buyer <-> sponsor, buyer <-> speaker and seller <-> speaker. Rules are read live (`_group_pair_allowed`, `can_request_meeting`, `request_meeting`, `accept_meeting_request`), so a change applies to the next request at once; pending requests stay.
- **The rules grid**: rows send, columns receive, one tick box per rule, saved as soon as it is ticked. On a phone (below 640 px) the grid becomes one card per sending group with a tick row per receiving group, so nothing scrolls sideways; from 640 px it is a table. Every box is named in full ("Buyer may request meetings with Seller").
- The **Request meeting** button on a profile shows only when `can_request_meeting()` allows it.

### Onboarding questions (NET-03-5)

- **Organizers** add questions on `/organize/interests/questions` (third tab of "Tags & groups"): a prompt (up to 200 characters), **single choice** (pick one) or **multiple choice** (pick any), and **required** or optional. Each question gets answers, and **each answer maps to one of the event's tags** (the answer text defaults to the tag's name). Questions can be edited, reordered and deleted; answers added and removed. At most 20 questions per event and 20 answers per question; a question without answers is not shown to attendees (the editor says so).
- **Attendees** meet the questions right after joining (`join` sends a new attendee to `/onboarding` when the event has questions) and **before recommendations**: `/recommendations` redirects to `/onboarding` until the attendee has saved their answers once, and again whenever a required question has no answer (for example one added later). Required questions must be answered (`NW021`); a single-choice question takes one answer (`NW020`).
- **Answers count as interests.** Saving calls `set_my_onboarding_answers(event, option_ids)`, which replaces the caller's answers in one transaction and gives them each chosen answer's tag as an **interest** (`attendee_tags`, kind `interest`), so it counts in `matchScore()` and `_is_match` like any picked interest. Archived tags are skipped; the 10-interest limit still applies (`NW010`).
- **Changing answers later**: "Your answers" on `/profile` shows the same questions. When an answer is changed, the tag of the old answer is removed from the interests (unless another chosen answer still gives it) and the new one is added; the tag picker below follows at once. Offers and "looking for" are never touched. Deleting a question or answer removes the replies to it but leaves interests people already got.
- **Data**: `onboarding_questions`, `onboarding_options` (`tag_id`), `onboarding_answers` and `onboarding_submissions` (migration `20261214055658_onboarding_questions.sql`). Questions and options: organizers write, the event's attendees read. Answers and submissions: the attendee and the event's organizers read; nobody writes them directly (only the RPC). Rules are mirrored in `src/lib/domain/onboarding.ts` (`answersToTags`, `interestChanges`, `checkAnswers`, `onboardingPending`).
- **Accessible**: one fieldset per question with the prompt as its legend and "(required)" or "(optional)"; native radio buttons and check boxes in 44 px rows; a missing required answer is announced and tied to its question (`aria-invalid`, `aria-describedby`). Details in [docs/modules/NET-03.md](docs/modules/NET-03.md#onboarding-questions-net-03-5).

### Errors, tests and accessibility

- Error codes: `NW009` tag archived, `NW010` more than 10 tags of one kind, `NW011` same tag as offer and seek, `NW019` group still has attendees, `NW020` two answers to a single-choice question, `NW021` a required question is unanswered.
- SQL tests: `interests_tags.test.sql`, `group_rules.test.sql`, `group_delete_guard.test.sql`, `interests_intents_security.test.sql`, `onboarding_questions.test.sql`. Unit tests: `src/lib/domain/{tags,tag-input,groups,interests-rules,onboarding}.test.ts` and the action tests next to the actions.
- End-to-end: `e2e/interests-intents.spec.ts` (main flows), `e2e/interests-accessibility.spec.ts` (axe on the tag editor, rules grid and tag picker at 375 px and 1440 px, no sideways scrolling, keyboard use, kind announcements) and `e2e/onboarding-questions.spec.ts` (questions end to end, with axe on the questions editor and the attendee questions screen). All need the local stack (`npm run db:start`).

## Matchmaking (NET-04)

Attendees get a short, explainable list of people worth meeting. Nothing is learned or hidden: the same rules that rank a person are the reasons shown on their card. Details, tests and security review: [docs/modules/NET-04.md](docs/modules/NET-04.md).

**Screens** (signed-in attendees): `/recommendations` ("Recommended for you") and `/recommendations/saved` ("Saved people").

- **The score.** `scoreMatch(you, them)` in `src/lib/domain/matching.ts` adds points for what two people have in common: **10** for each shared interest, **20** for each time one person offers what the other looks for (checked both ways), and **+5** when the event's group rules say the two groups are meant to meet (only when something else matched). A pair that shares nothing scores 0 and is never shown, and a pair that the group rules forbid in both directions never matches. The list shows the **top 20**, best match first; equal scores are ordered by name, so the list is the same on every visit. The database applies the same rule (`_is_match`) to decide who may appear at all, so the app can never show someone the database would not.
- **Reasons.** Every card says why in plain words, for example "Offers Payments, which you look for", "Looks for Cloud hosting, which you offer", "You are both interested in AI". A reason only names tags the two people have in common; nothing else about the other person's tags is shown.
- **Skip.** Hides a person from your recommendations. A toast says "Skipped <name>" with an **Undo** button for **5 seconds**; after that, **Show the N skipped people again** (bottom of the list) brings everyone back. Skipping is private: the other person is never told.
- **Save.** Keeps a person for later and moves them to the Saved list. Also private.
- **Saved list.** Everyone you saved, with their reasons, **Request meeting** (opens `/requests?to=<id>`) and **Unsave**. Someone who has since hidden their profile, blocked you or left the event drops out of the list; saving them again is only possible while they are visible to you. Request meeting is disabled, with the reason written under the button, when the event is not open or the group rules do not let you request a meeting.
- **Empty states.** No event joined; no tags yet (lists Interests, What you offer, What you look for and links to your profile); you skipped everyone (with Show skipped again); nobody matches yet; nothing saved yet.
- **Loading and errors.** While the list loads, placeholder cards of the same shape are shown. A failed load shows a message and **Try again**.
- **Phones and keyboards.** Cards stack in one column below 640 px (two columns on wider screens). Save, Skip, Unsave and Request meeting are 44 px tall on a phone (`h-11 sm:h-9`). Every button names the person (for example "Skip Sample Attendee 02"). After a card leaves the list, keyboard focus moves to the next card (or the page title when the list is empty).
- **Accessibility checks.** `e2e/recommendations-polish.spec.ts` runs axe-core on Recommended, Saved and the no-tags state at 375 px and 1440 px and fails on critical or serious issues (axe-core is MPL-2.0, so it is not a dependency; see `e2e/support/axe.ts`).
- **Organizer controls** (`/organize/matchmaking`, NET-04-5):
  - **Weights.** Owners and admins set a whole number from **0 to 5** for each factor: shared interests, offer meets seek, and group pair. One step is worth 5 points, so the defaults 2, 4 and 1 are exactly the 10, 20 and 5 points above and an event that never opens this page ranks people as before. **0 switches a factor off**: someone who only matched through it is no longer recommended. The weights rank Recommended for you and the Saved list for everyone in the event from their next visit. Restore defaults puts 2, 4, 1 back.
  - **Pins.** Owners and admins pin a person to a group ("recommend Sample Attendee 10 to everyone in Buyer"). Pinned people appear **at the top** of each member's Recommended for you with a **Featured** label, even when they share nothing with that member (the card then says "Suggested by the event organizers."). A pin never overrides privacy or the group rules: a person who is hidden, blocked either way, not joined, in a group that cannot meet the member's, or already saved or skipped by the member is not shown. Featured people count towards the top 20. Remove takes a pin away.
  - **Preview.** Any organizer (owner, admin or staff) opens `/organize/matchmaking/preview`, searches an attendee by name and sees their ranked list with each reason, score and the Featured people, **without signing in as them**. It uses the event's weights and pins. It does **not** apply the attendee's private blocks, saves and skips (organizers must not learn them), so it can differ slightly from what the attendee sees; the page says so.
  - **Who may do what.** Staff can open both pages and see the weights and pins, but the controls are not shown to them and the database refuses their writes (row-level security on `matchmaking_settings` and `matchmaking_pins`). Other organizations see nothing; platform admins read only.
  - **Accessibility.** Every field has a label and help text, errors are announced next to the field, and the screens use the shared page components of `UI.md` (light and dark). `e2e/matchmaking-controls.spec.ts` and `e2e/ui-consistency.spec.ts` run axe on the settings page and the preview at 375 px and 1440 px (critical and serious issues fail).
- **Data.** Saves and skips live in `networking.recommendation_actions` (private to the attendee who made them). All writes go through `set_recommendation_action()`.
- SQL tests: `supabase/tests/recommendations.test.sql`, `recommendation_actions.test.sql`, `matchmaking_security.test.sql`, `recommendation_undo.test.sql`, `matchmaking_controls.test.sql`.

## Journey tests (NET-E2E)

The six journeys of [JOURNEYS.md](JOURNEYS.md) run as Playwright tests, one file each: `e2e/organizer-setup.spec.ts`, `join-and-match.spec.ts`, `book-meeting.spec.ts`, `chat-and-contacts.spec.ts`, `safety.spec.ts` and `organizer-results.spec.ts`. They use the seed data, sign in through the email code that local Supabase puts in Mailpit, and fake data only. CI runs them in the `journeys` job of `.github/workflows/ci.yml`.

Run them locally (Docker running, `.env.local` set up as in "Local setup"):

```bash
npm ci
npx playwright install chromium   # once
npm run db:start                  # skip if the local stack is already running
npm run db:reset                  # the journeys change data: always start from a fresh seed
npm run test:journeys
```

- The journeys run one after the other in file order and depend on a freshly reset database (a second run needs another `npm run db:reset`). Run one file with `npm run test:journeys -- e2e/book-meeting.spec.ts`; it also needs a fresh database.
- The seed's meeting times are fixed dates (10 and 11 Dec 2026) and the request form only offers times that have not started yet, so before the run `e2e/support/shift-seed-dates.sql` moves the seed event to start tomorrow when its dates are over (set `E2E_SKIP_SEED_SHIFT=1` to skip it). A few steps use `psql` inside the `supabase_db_event-networking` container (`E2E_DB_CONTAINER`, or `E2E_DB_URL` for another Postgres) to read the outbox or to call a function "by force"; see `e2e/support/db.ts`. Never point it at a real project.
- The journeys sign in many times from one address, so the test server that Playwright starts runs with `SIGN_IN_RATE_LIMIT_PER_MINUTE=1000` (the NET-SEC sign-in limit is 10 a minute per address). If you point the tests at a server you started yourself (`E2E_BASE_URL`, or one already running on the port), start it with the same variable.
- A step that fails because of an open bug is marked `test.fail(...)` with the issue number: it shows as passed while the bug exists and fails when the bug is fixed, which is the reminder to remove the mark. A step that needs an unfinished module or an unmerged Stretch is `test.skip` with the stage key in its name. The status of every step is in [docs/modules/NET-E2E.md](docs/modules/NET-E2E.md).

## Deploying (Netlify)

Netlify project `thinkbit-networking` (https://thinkbit-networking.netlify.app), production branch `release`. Every PR gets a free Deploy Preview; the organizer merges `main` into `release` to update the live site (the free plan allows about 20 production deploys a month). `netlify.toml` sets the build. Set the three env variables above in Project configuration → Environment variables. CI builds with placeholder values, so real keys exist only in Netlify.
