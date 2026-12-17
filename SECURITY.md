# Security

Security notes for Event Networking, written for the NET-SEC hardening pass (2026-12-13). It covers every module merged so far; a module that finishes later is checked by its own Test stage, and the automated checks below fail when it breaks the rules.

**Report a suspected vulnerability, data breach or leaked credential to the IS&T Team at ist@thinkbitsolutions.com right away.** Do not open a public issue with details. Never paste keys or tokens into issues, chat or code; if one leaks, rotate it first.

## 1. Response headers

Every response carries these headers, including redirects, the 403 page, error responses and static files.

| Header | Value | Set by |
|---|---|---|
| `Content-Security-Policy` | pages, redirects, 403: per-request nonce policy (below); static files: `frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'` | `src/proxy.ts`, `next.config.ts` |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` (no `preload`: it is hard to undo on a shared domain) | both |
| `X-Content-Type-Options` | `nosniff` | both |
| `X-Frame-Options` | `DENY` (legacy twin of `frame-ancestors 'none'`) | both |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | both |
| `Permissions-Policy` | camera, microphone, geolocation, payment, usb off | both |
| `Cross-Origin-Opener-Policy` | `same-origin` | both |

The page policy (`buildCsp()` in `src/lib/security/headers.ts`): `default-src 'self'`; `script-src 'self' 'nonce-<random per request>' 'strict-dynamic'` (no `unsafe-inline`, no `unsafe-eval` in production); `frame-ancestors 'none'`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`; `img-src` own files, `blob:` and `data:` (photo preview, QR codes), the Supabase origin (signed photo URLs) and Google profile pictures; `connect-src` own origin and Supabase; `upgrade-insecure-requests`.

How it works: `src/proxy.ts` makes a fresh nonce for each request and forwards it, so Next puts it on its own scripts, and the root layout puts it on the theme script. The root layout reads the request headers, so every page is rendered per request (a nonce cannot work on a cached page).

Known trade-off: `style-src` allows `'unsafe-inline'` because the UI kit (sonner, Radix) and React style attributes need it. Scripts are what the nonce protects; inline styles cannot run code.

Tests: `src/lib/security/headers.test.ts` (policy contents, `next.config.ts` rules, header values) and `src/proxy.test.ts` (headers on a page, a redirect, a 403 and an error, and a new nonce each request).

## 2. Rate limits

| What | Limit | Refused with |
|---|---|---|
| Sign-in: email code request, code check, Google start and the Google return (`/auth/callback`) | **10 per minute per address, shared** (the 11th in a minute is refused) | "Too many sign-in attempts from your network. Wait a minute, then try again." on `/login` |
| Joining an event | 10 failed attempts in 15 minutes per user | `NW012` (database) |
| Badge scans | 10 wrong codes in 15 minutes per user | `NW015` (database) |
| Chat messages | 20 per minute per attendee | `NW014` (database) |
| Meeting requests | the organizer's daily and pending limits | `NW016`, `NW017` (database) |

**Public forms.** The app has no public pages besides `/login` (`PUBLIC_ROUTES` in `src/lib/routes.ts`): its three forms (email code, code check, Google) and the OAuth return are the public entry points, and all four are limited. Every other form needs a signed-in user and is limited per user in the database (table above).

How the sign-in limit works: `src/lib/security/rate-limit.ts` is a sliding-window counter (exact: any 60 seconds hold at most 10 attempts; refused attempts are not counted, so a block never grows). It is applied in `src/app/auth/actions.ts` and `src/app/auth/callback/route.ts` before Supabase is called, so a refused attempt sends no email. The address comes from `x-nf-client-connection-ip` (set by Netlify), then `x-real-ip`, then the *last* `x-forwarded-for` entry; the first entry is client-controlled and is never trusted, so inventing addresses does not dodge the limit.

Limits to know about:
- **Per server instance.** The counters live in memory, so on serverless hosting each instance counts on its own. It stops a script from hammering the forms; the stronger limits are the ones Supabase Auth applies itself (set in the project's Auth settings) and the database limits above. A shared store (database table or Redis) would be needed for one global counter; the sign-in forms are anonymous and this app grants `anon` nothing, so it was not added here.
- **Shared addresses.** Many attendees behind one venue Wi-Fi share one public address, so 10 sign-ins a minute can be too tight at the door. Raise it for event day with the environment variable `SIGN_IN_RATE_LIMIT_PER_MINUTE` (a whole number from 1 to 9999; invalid values keep 10). It is not a secret.

Tests: `src/lib/security/rate-limit.test.ts` (window, per-address, memory bound, address headers) and `src/app/auth/rate-limit.test.ts` (the 11th attempt on each form, shared allowance, code brute force, spoofed `X-Forwarded-For`, OAuth return, the env setting).

## 3. Row level security audit

Method: queried `pg_class` / `pg_policies` / `pg_proc` on a database built from all migrations, and made the checks permanent in `supabase/tests/security_hardening.test.sql` (part of `bash supabase/tests/run.sh`), so a later module that adds a table or function against these rules fails the SQL tests.

What the audit checks, and the result:
- All **31 tables** in schema `networking` have RLS enabled.
- Every table has a policy for each of select, insert, update and delete, or no grant for it. **Before this pass 10 tables lacked an explicit policy for at least one command** (RLS already denied them by default, so no data was exposed). Nine now have an explicit `<table>_<command>_none` policy (`attendee_blocks`, `attendee_tags`, `audit_log`, `availability_blocks`, `matchmaking_pins`, `meeting_participants`, `messages`, `organizations`, `profiles`; migration `20261213150325_security_hardening.sql`). The tenth, `meeting_feedback`, is kept as NET-07-5 designed it: its writes are revoked from clients, and the audit accepts that as an explicit denial.
- Every policy is `to authenticated`. No policy, table, view, sequence or function is granted to `anon` or `public`. **Fixed:** four trigger functions were executable by clients (`matchmaking_settings_stamp`, `matchmaking_pins_stamp`, `request_limits_stamp` by `anon` too, and `attendees_photo_path_guard` by `authenticated`); EXECUTE is now revoked. They could not be called directly, so this was hygiene, not an exposure.
- Every SECURITY DEFINER function pins `search_path` to empty; `_`-prefixed internal helpers are not executable by clients.
- The RPCs granted to clients check the caller first (`auth.uid()` or a helper such as `can_manage_event`). The audit query found two that delegate the check to an internal helper (`save_meeting_feedback` → `_feedback_target`, `sponsor_leads` → `_sponsor_leads_access`); both were read and are correct.
- The view `attendee_directory` runs as its owner on purpose and applies `can_see_attendee()` for the caller; it never selects `email`, `user_id` or `badge_code`. `anon` has no grant on it.

Policies by table (generated from the database; the part in brackets is the helper each policy calls, `nobody` is a deny-all policy):

| Table | RLS | Purpose | Policies (command, name, who or what it checks) |
|---|---|---|---|
| `attendee_blocks` | on | Blocks between attendees | select `attendee_blocks_select_blocker_or_managers` (can_manage_event, is_my_attendee)<br>insert `attendee_blocks_insert_blocker` (is_my_attendee)<br>update `attendee_blocks_update_none` (nobody)<br>delete `attendee_blocks_delete_blocker` (is_my_attendee) |
| `attendee_groups` | on | Attendee groups of an event | select `attendee_groups_select` (can_manage_event, is_admin, is_event_attendee)<br>insert `attendee_groups_insert` (can_manage_event)<br>update `attendee_groups_update` (can_manage_event)<br>delete `attendee_groups_delete` (can_manage_event) |
| `attendee_reports` | on | Reports about profiles | select `attendee_reports_select_managers` (can_manage_event, is_admin)<br>insert `attendee_reports_insert_reporter` (is_my_attendee)<br>update `attendee_reports_update_managers` (can_manage_event)<br>delete `attendee_reports_delete_managers` (can_manage_event) |
| `attendee_tags` | on | Interest / offer / seek tags per attendee | select `attendee_tags_select_visible` (can_see_attendee, is_admin, is_my_attendee)<br>insert `attendee_tags_insert_own_or_managers` (can_manage_event, is_my_attendee)<br>update `attendee_tags_update_none` (nobody)<br>delete `attendee_tags_delete_own_or_managers` (can_manage_event, is_my_attendee) |
| `attendees` | on | A person in one event (has email, badge code) | select `attendees_select_own_managers_or_platform` (auth.uid, can_manage_event, is_admin)<br>insert `attendees_insert_managers` (can_manage_event)<br>update `attendees_update_own_or_managers` (auth.uid, can_manage_event)<br>delete `attendees_delete_managers` (can_manage_event) |
| `audit_log` | on | Append-only actor/action log | select `audit_log_select_managers` (has_org_role, is_admin)<br>insert `audit_log_insert_self` (auth.uid, is_org_member)<br>update `audit_log_update_none` (nobody)<br>delete `audit_log_delete_none` (nobody) |
| `availability_blocks` | on | Slots an attendee cannot meet in | select `availability_blocks_select_own_or_managers` (can_manage_event, is_admin, is_my_attendee)<br>insert `availability_blocks_insert_own` (is_my_attendee)<br>update `availability_blocks_update_none` (nobody)<br>delete `availability_blocks_delete_own` (is_my_attendee) |
| `badge_failures` | on | Wrong badge codes (rate limit) | select `badge_failures_select_own` (auth.uid)<br>insert `badge_failures_insert_none` (nobody)<br>update `badge_failures_update_none` (nobody)<br>delete `badge_failures_delete_none` (nobody) |
| `contacts` | on | Saved contacts and private notes | select `contacts_select_owner` (is_my_attendee)<br>insert `contacts_insert_none` (nobody)<br>update `contacts_update_owner` (is_my_attendee)<br>delete `contacts_delete_owner` (is_my_attendee) |
| `events` | on | Events owned by an organization | select `events_select_staff_attendee_or_platform` (can_manage_event, is_admin, is_event_attendee)<br>insert `events_insert_org_managers` (has_org_role)<br>update `events_update_org_managers` (has_org_role)<br>delete `events_delete_org_managers` (has_org_role) |
| `group_rules` | on | Who may request whom | select `group_rules_select` (can_manage_event, is_admin, is_event_attendee)<br>insert `group_rules_insert` (can_manage_event)<br>update `group_rules_update` (can_manage_event)<br>delete `group_rules_delete` (can_manage_event) |
| `join_failures` | on | Failed join attempts (rate limit) | select `join_failures_select_own` (auth.uid)<br>insert `join_failures_insert_none` (nobody)<br>update `join_failures_update_none` (nobody)<br>delete `join_failures_delete_none` (nobody) |
| `locations` | on | Tables and rooms | select `locations_select` (can_manage_event, is_admin, is_event_attendee)<br>insert `locations_insert` (can_manage_event)<br>update `locations_update` (can_manage_event)<br>delete `locations_delete` (can_manage_event) |
| `matchmaking_pins` | on | Featured people per group | select `matchmaking_pins_select` (can_manage_event, is_admin)<br>insert `matchmaking_pins_insert` (has_org_role)<br>update `matchmaking_pins_update_none` (nobody)<br>delete `matchmaking_pins_delete` (has_org_role) |
| `matchmaking_settings` | on | Match weights per event | select `matchmaking_settings_select` (can_manage_event, is_admin, is_event_attendee)<br>insert `matchmaking_settings_insert` (has_org_role)<br>update `matchmaking_settings_update` (has_org_role)<br>delete `matchmaking_settings_delete` (has_org_role) |
| `meeting_feedback` | on | Per-attendee meeting feedback | select `meeting_feedback_select_own` (is_my_attendee)<br>insert, update, delete: no policy, privileges revoked from clients (writes only through `save_meeting_feedback()` / `set_meeting_happened()`) |
| `meeting_participants` | on | Trigger-written participant rows (double-booking index) | select `meeting_participants_select_own_or_managers` (can_manage_event, is_admin, is_my_attendee)<br>insert `meeting_participants_insert_none` (nobody)<br>update `meeting_participants_update_none` (nobody)<br>delete `meeting_participants_delete_none` (nobody) |
| `meeting_requests` | on | Meeting requests | select `meeting_requests_select_parties_or_managers` (can_manage_event, is_admin, is_my_attendee)<br>insert `meeting_requests_insert_sender` (can_request_meeting, is_my_attendee)<br>update `meeting_requests_update_parties_or_managers` (can_manage_event, is_my_attendee)<br>delete `meeting_requests_delete_managers` (can_manage_event) |
| `meeting_windows` | on | Meeting windows per day | select `meeting_windows_select` (can_manage_event, is_admin, is_event_attendee)<br>insert `meeting_windows_insert` (can_manage_event)<br>update `meeting_windows_update` (can_manage_event)<br>delete `meeting_windows_delete` (can_manage_event) |
| `meetings` | on | Scheduled meetings | select `meetings_select_participants_or_managers` (can_manage_event, is_admin, is_my_attendee)<br>insert `meetings_insert_managers` (can_manage_event)<br>update `meetings_update_participants_or_managers` (can_manage_event, is_my_attendee)<br>delete `meetings_delete_managers` (can_manage_event) |
| `messages` | on | Chat between two attendees | select `messages_select_parties` (is_my_attendee)<br>insert `messages_insert_sender_with_meeting` (can_message, is_my_attendee)<br>update `messages_update_recipient` (is_my_attendee)<br>delete `messages_delete_none` (nobody) |
| `org_roles` | on | Organizer roles per organization | select `org_roles_select_staff_or_own` (auth.uid, is_admin, is_org_member)<br>insert `org_roles_insert_managers` (has_org_role)<br>update `org_roles_update_managers` (has_org_role)<br>delete `org_roles_delete_managers` (has_org_role) |
| `organizations` | on | Tenants | select `organizations_select_staff_attendee_or_platform` (is_admin, is_event_attendee, is_org_member)<br>insert `organizations_insert_none` (nobody)<br>update `organizations_update_managers` (has_org_role)<br>delete `organizations_delete_owner` (has_org_role) |
| `outbox` | on | Simulated email queue (nothing is sent) | select `outbox_select_managers` (has_org_role, is_admin)<br>insert `outbox_insert_staff_queued` (is_org_member)<br>update `outbox_update_managers` (has_org_role)<br>delete `outbox_delete_managers` (has_org_role) |
| `profiles` | on | One row per auth user | select `profiles_select_own_colleagues_or_platform` (auth.uid, is_admin)<br>insert `profiles_insert_own` (auth.uid)<br>update `profiles_update_own` (auth.uid)<br>delete `profiles_delete_none` (nobody) |
| `recommendation_actions` | on | Saved / skipped people | select `recommendation_actions_select_own` (is_my_attendee)<br>insert `recommendation_actions_insert_own` (can_see_attendee, is_my_attendee)<br>update `recommendation_actions_update_own` (can_see_attendee, is_my_attendee)<br>delete `recommendation_actions_delete_own` (is_my_attendee) |
| `request_limits` | on | Per-event request limits | select `request_limits_select` (can_manage_event, is_admin, is_event_attendee)<br>insert `request_limits_insert` (has_org_role)<br>update `request_limits_update` (has_org_role)<br>delete `request_limits_delete` (has_org_role) |
| `slots` | on | Bookable time slots | select `slots_select` (can_manage_event, is_admin, is_event_attendee)<br>insert `slots_insert_none` (nobody: only `generate_slots()`, NET-05-3)<br>update `slots_update_none` (nobody, NET-05-3)<br>delete `slots_delete` (can_manage_event) |
| `tag_categories` | on | Organizer-defined tag categories | select `tag_categories_select` (can_manage_event, is_admin, is_event_attendee)<br>insert `tag_categories_insert` (can_manage_event)<br>update `tag_categories_update` (can_manage_event)<br>delete `tag_categories_delete` (can_manage_event) |
| `tags` | on | Organizer-defined tags | select `tags_select` (can_manage_event, is_admin, is_event_attendee)<br>insert `tags_insert` (can_manage_event)<br>update `tags_update` (can_manage_event)<br>delete `tags_delete` (can_manage_event) |
| `user_roles` | on | Platform admins (read-only operators) | select `user_roles_select_own_or_admin` (auth.uid, is_admin)<br>insert `user_roles_insert_admin` (is_admin)<br>update `user_roles_update_admin` (is_admin)<br>delete `user_roles_delete_admin` (is_admin) |

Storage policies on `storage.objects` (bucket `profile-photos`): `profile_photos_select`, `profile_photos_insert_own`, `profile_photos_update_own`, `profile_photos_delete_own`, all `to authenticated`, using `can_read_profile_photo()` / `can_write_profile_photo()`.

## 4. Storage buckets

| Bucket | Public | Size limit | Allowed types | Paths |
|---|---|---|---|---|
| `profile-photos` | **no** (signed URLs only) | 2 MB (`file_size_limit`) | `image/png`, `image/jpeg`, `image/webp` (`allowed_mime_types`) | `<event_id>/<attendee_id>/<file>` |

The limits are bucket settings, so Supabase Storage enforces them on every upload, whoever sends it. The upload form also checks size, declared type and the real file header (magic bytes) on the server (`checkPhoto()`), so a renamed file is refused. `supabase/tests/security_hardening.test.sql` fails for any bucket that is public, has no size limit, allows more than 5 MB, or has no exact list of types (no wildcard, SVG or HTML). Photos are served from the Supabase domain, not from the app's origin, so a hostile file cannot run in the app's session. Optional: also lower the project-wide Storage upload limit in the Supabase dashboard (Storage → Settings); the local `supabase/config.jsonc` default of 50 MiB only applies on a laptop.

## 5. Dependencies

`npm run audit:deps` (`npm audit --audit-level=high`). Result on 2026-12-13: **0 vulnerabilities** (none low, moderate, high or critical), so there is nothing to explain. Re-run it before every release. Licenses: MIT / Apache-2.0 / BSD / ISC only, no GPL/AGPL (CI runs the license check). This pass added no dependency.

## 6. Logs

Rule: no log line contains an email, phone number, token or full request body.
- Server code logs fixed text, error names and SQLSTATE codes only. `src/lib/security/log-guard.test.ts` fails when a server `console` call prints an error message or stack, form data or a request body, an email, a phone number, a token or secret, or a whole object. Use `logError(label, error)` from `src/lib/security/redact.ts` for new failures.
- `src/instrumentation.ts` wraps the server console so lines written by libraries and by Next itself are masked too: emails, Philippine (+63 / 09 / (02)) and international phone numbers, JWTs, bearer tokens, Supabase keys, `token=` / `password=` pairs, OAuth `code=` values and 32+ character opaque strings (badge codes). Objects print with keys like `email`, `phone`, `token`, `body`, `note` and `message` hidden (`redact.test.ts`, `instrumentation.test.ts`).
- The browser error boundaries log the error object to the browser console only (never to the server logs).

Not covered: access logs kept by the hosting platform record request URLs. The email-code step of `/login` puts the address in the page URL (`/login?step=code&email=...`), so it can appear in platform access logs and browser history. Moving it to a short-lived HttpOnly cookie changes the sign-in flow, so it is tracked as a separate issue ([thinkbit/event-networking#87](https://github.com/thinkbit/event-networking/issues/87)) rather than done here.

## 7. Other rules that already hold

- Server code checks access with `requireUser()` / `requireOrganizer()` / `requireRole("admin")`; the proxy check is optimistic and RLS is the real check.
- `next` redirect targets are restricted to same-origin paths (`safeNextPath()`).
- Emails are never sent; they are rows in `networking.outbox`.
- CSV exports neutralize cells that start with `=`, `+`, `-` or `@` and never contain messages, notes or badge codes.
- No secrets in the repository: configuration comes from environment variables (`src/lib/env.ts`).
