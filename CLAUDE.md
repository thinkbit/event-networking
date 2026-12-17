# CLAUDE.md: Event Networking

Conventions for Claude Code (and humans) working in this repo. Read `SCOPE.md` and your GitHub issue first. The data model, helpers, RPCs and error codes are in `README.md` → "Data model": read it before writing SQL or queries.

@AGENTS.md

## Stack
- Next.js 16 (App Router, `src/` dir) + React 19 + TypeScript strict
- Tailwind CSS v4 + shadcn/ui (new-york style, Radix primitives, lucide icons)
- Supabase (Postgres + Auth with email code and Google + Storage) via `@supabase/ssr`
- Vitest for unit tests, ESLint (eslint-config-next), Node 22, npm (commit `package-lock.json`)
- zod is installed: validate every form/action input on the server with it

## Folder structure
```
src/
  app/
    (app)/            signed-in area, wrapped in the app shell (header + sidebar)
      organize/       organizer pages (proxy + organize/layout.tsx require an org role)
      admin/          platform-admin pages, read-only (proxy + admin/layout.tsx enforce role)
    auth/             sign-in server actions (email code, Google, sign-out) + /auth/callback
    login/ forbidden/ login page and 403 page
  components/
    ui/               shadcn/ui components (generated style, edit sparingly)
    app-shell/        header, sidebar nav, mobile sheet, user menu
    empty-state.tsx   use for empty lists / no results
    placeholder-page.tsx  "Coming in NET-xx" body; replace it when you build the page
  config/
    app.ts            app name, DB schema name, default time zone
    navigation.ts     sidebar items per audience (attendee / organizer / platform admin), each mapped to its NET-xx key
  lib/
    supabase/         client.ts (browser), server.ts (RSC/actions/routes), middleware.ts (proxy), types.ts
    auth/             session.ts (getCurrentUser/requireUser/requireRole/requireOrganizer), roles.ts, login-input.ts
    domain/           pure rules + tests: matching.ts, slots.ts, profile.ts, errors.ts (no I/O)
    active-event.ts   "current event" cookie convention
    env.ts            typed env access
    routes.ts         public/admin/organizer route lists used by the proxy
  proxy.ts            Next 16 name for middleware.ts: session refresh + route protection
supabase/migrations/  SQL migrations (timestamped, never edit a merged one; add a new file)
supabase/seed.sql     fake demo data for `supabase db reset` (local only)
supabase/tests/       SQL/RLS tests (rls_test.sql) + local runner (run.sh) + auth stub (local only)
```

## Supabase
- Import clients only from `@/lib/supabase/{client,server}`. Never call `createClient` from `@supabase/supabase-js` directly in app code.
- All tables live in schema `networking`; the clients default to it, so `supabase.from("events")` targets `networking.events`.
- **Roles.** Platform: `user_roles` / `is_admin()` = operators, **read-only** across orgs (`admin`; missing row = `user`). Org staff: `org_roles` (`owner`, `admin`, `staff`). Attendees: anyone with a **joined** `attendees` row in an event; they are not org members. A user can be all three.
- **Tenancy.** Organizations own events (`events.org_id`). Every event-scoped table has `event_id uuid not null references networking.events (id) on delete cascade`, and references other event-scoped rows with a composite FK `(event_id, x_id) references networking.t (event_id, id)`; give new tables `unique (event_id, id)` so others can reference them the same way. Org-level tables (`outbox`, `audit_log`) carry `org_id` and reference events with `(org_id, event_id)`.
- **Every table needs RLS**: `alter table ... enable row level security;` plus one explicit policy per command, `to authenticated`. Never add an `anon` policy or grant; `anon` gets nothing in this app.
- **Which helper to use** (never write ad-hoc joins on `org_roles`/`attendees` in policies):
  - organizer of the row's event → `networking.can_manage_event(event_id)`
  - org-level settings / staff / outbox → `networking.has_org_role(org_id, array['owner','admin'])`; any staff → `networking.is_org_member(org_id)`
  - "my own row" for attendee data → `networking.is_my_attendee(attendee_id)` (in WITH CHECK too, so nobody writes as someone else)
  - event config readable by attendees → `networking.is_event_attendee(event_id)`
  - reading another attendee → `networking.can_see_attendee(attendee_id)` (visibility + blocks); in app code read others from the **`attendee_directory` view**, never from `attendees` (it has emails and badge codes)
  - meeting requests → `networking.can_request_meeting(from, to)` (group rules, blocks, visibility, event open)
  - chat → `networking.can_message(sender, recipient)` (non-cancelled meeting, no block)
  - platform admin → add `or (select networking.is_admin())` to **SELECT** policies only; never to writes, and not to private tables (messages, contacts, recommendation_actions)
- **RPC rules.** New SECURITY DEFINER functions: `set search_path = ''`, schema-qualify every name (`pg_catalog.` for ambiguous built-ins), check the caller first (`auth.uid()`, `networking.can_manage_event`, `networking.my_attendee_id`), raise `NWxxx` codes for business errors (add new codes to README, `src/lib/domain/errors.ts` and its test), then `revoke all ... from public, anon` and `grant execute ... to authenticated`. Helpers that take arbitrary attendees must either only answer about the caller or not be granted to `authenticated` (prefix `_`).
- **Do not bypass the RPCs:** accept meetings only with `accept_meeting_request()`; create slots with `generate_slots()`; join with `join_event()`; QR contacts with `save_contact_by_badge()`. `meeting_participants` is trigger-written; never insert it.
- **Double-booking is enforced in the database** (README "No double-booking"). Do not "check then insert" in app code as the only guard; handle `NW001`/`NW002`/`23505` and show `errorMessage(error)` from `@/lib/domain/errors`.
- Column limits are enforced by guard triggers (attendees self-edit, request transitions, meeting cancel-only for attendees, messages read-only except `read_at`). If you need a new editable column, update the trigger in a new migration.
- After changing SQL: update `src/lib/supabase/types.ts` in the same PR (hand-tuned string unions for CHECK columns; if you regenerate with `npx supabase gen types typescript --project-id <ref> --schema networking`, re-add the unions, Functions docs and helper types), add RLS checks to `supabase/tests/rls_test.sql` and run `bash supabase/tests/run.sh` (README "Testing the database").
- Server code must check access with `requireUser()` / `requireOrganizer()` / `requireRole("admin")` from `@/lib/auth/session`; the proxy check is only optimistic and RLS is the real check.
- Profile photos (NET-02): use a **private** Storage bucket with paths `<event_id>/<attendee_id>/...`, size/type limits, and signed URLs; store the path in `attendees.photo_path`.

## Rules
- **Fake data only.** Seeds, tests, screenshots and fixtures use placeholder names ("Sample Attendee 01") and `@example.com` / `@example.ph` emails. No real attendee, client or employee data (RA 10173).
- **No secrets in code.** Read config from env via `src/lib/env.ts`; add every new variable to `.env.example` with a placeholder.
- **Emails are never sent.** Write them to `networking.outbox` (status `queued`). Attendee-triggered emails are written by SECURITY DEFINER functions (attendees cannot insert into the outbox).
- **Matching is rule-based and explainable.** Use `matchScore()` / `rankRecommendations()` from `@/lib/domain/matching`; keep it in sync with `networking._is_match` (used for `matches` visibility).
- **Slots and times:** generate with `generate_slots()` (mirrored by `generateSlots()`); store `timestamptz`; display in the event's `time_zone` (default Asia/Manila) with `formatLocalTime()` / `formatSlotLabel()`.
- **Dependencies: MIT / Apache-2.0 / BSD / ISC only.** No GPL/AGPL (CI license check fails the PR). Prefer what is already installed (check the license of any QR or CSV library before adding it). Exception (approved by the organizer): MPL-2.0 is allowed for **dev-only, unmodified** test tools, such as `@axe-core/playwright` and `axe-core` (in `devDependencies`, never in the production build). Say so in the PR description.
- Stay inside your task's scope. When you build a page, replace its `<PlaceholderPage />` and keep the nav entry in `src/config/navigation.ts`.
- UI: shadcn/ui components + Tailwind tokens (`bg-primary`, `text-muted-foreground`, `bg-brand`); no hardcoded colors. Mobile-first (attendees use phones), check 375px and 1440px. Labels on inputs, `aria-label` on icon-only buttons, visible focus.

## Avoiding merge conflicts (many people work at once)
- **Pull before you continue.** After every merge to `main`, the "Keep PRs up to date" workflow merges `main` into each open PR branch (and resolves conflicts with Claude when needed). Run `git pull` on your branch before making more changes, and never force-push over those commits.
- **Update from `main` first.** Before opening the PR, and again before clicking "Fixes pushed": `git fetch origin && git merge origin/main`, resolve any conflicts, then rerun all checks. Never open a PR that GitHub shows as "has conflicts".
- **Migration file names use the current UTC time**, never `000000`: `supabase/migrations/$(date -u +%Y%m%d%H%M%S)_short_name.sql`. No two files may share the number (Supabase identifies migrations by it). If, after updating from `main`, another migration has the same number as yours, rename yours to a later time and update every reference to it.
- **SQL tests go in a new file** `supabase/tests/<topic>.test.sql`; never append to another task's test file. `bash supabase/tests/run.sh` runs `rls_test.sql` and then every `*.test.sql` file automatically.
- **Document your module in its own file, not README.** Screens, rules, new tables and functions, and SQL tests go in `docs/modules/<KEY>.md` (for example `docs/modules/NET-04.md`; create it if missing). Edit `README.md` only for project-wide changes (setup steps, scripts, env vars), and add a line rather than rewriting one.
- **Shared code files: add, don't rewrite.** In `src/lib/supabase/types.ts` add new tables and functions as their own blocks; don't reorder or reformat existing ones. In `src/config/navigation.ts` change only your own entries. Import from the module file directly (for example `@/lib/domain/matching`) instead of adding lines to a shared `index.ts`.

## Before opening a PR
```
npm run lint && npm run typecheck && npm test && npm run build
```
All must pass (CI runs the same plus a license check). Build must work with placeholder env values: no network calls at build time. If you touched SQL, also run `bash supabase/tests/run.sh` locally.

## Git
- Branch: `feat/net-XX-short-name` (or `fix/...`). Never push to `main`.
- Conventional Commits: `feat: add events CRUD (NET-01)`, `fix: ...`, `chore: ...`, `test: ...`, `docs: ...`.
- PR title `[NET-XX-n] <issue title>`, body includes `Closes #<n>`.
