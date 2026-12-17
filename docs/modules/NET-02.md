# NET-02 Profiles & directory

Notes per stage. The profile and join screens (NET-02-1) are described in README "Profiles and join (NET-02-1)".

## NET-02-2: Directory and visibility

- **`/directory`** lists the current event's attendees from `attendee_directory` (name, title, company, photo, group; never an email). Search (name, company, title; every word must match, accents and case ignored) and the company / group / tag filters are a plain GET form, combine with AND and live in the URL (`?q=&company=&group=&tag=&page=`); "Clear filters" restores the full list. The logic is `src/lib/domain/directory.ts` (`filterDirectory`, `parseDirectoryParams`, `paginate`); reads are in `src/lib/attendee/directory.ts`. Filter values are applied in memory to what RLS returned, so nothing is interpolated into a query.
- **`/directory/<attendee id>`** shows bio, links, group and tags (interests, offers, looking for). The id must belong to the **current** event and be visible to the caller, otherwise it is a 404 (other event, hidden attendee and unknown id look the same). **Request meeting** appears when `can_request_meeting(me, them)` is true (group rules, blocks, event open) and links to `/requests?to=<id>` (built in NET-06).
- **Visibility** is set on `/profile` ("Who can see my profile"): `everyone`, `matches` or `hidden`. It is applied by the database (`can_see_attendee`), so directory, tags, photos and profile pages all follow it. Organizers always see everyone. **Hidden** means gone from the directory and its search for everyone but organizers (and the attendee themself), also for people who share a meeting request or meeting with them: the list reads the `directory_listing` view (`can_list_attendee`, bug #92). Those people still see the hidden attendee on the request, meeting and chat itself and can open the profile from there (`attendee_directory`), so existing meetings keep working.
- Every page under `(app)` has a loading skeleton (`loading.tsx`) and an error screen with retry (`error.tsx`); `/directory` has its own skeleton and empty / no-results states.
- No new migration. Tests: `supabase/tests/directory.test.sql`.

## NET-02-3: Tests and hardening

What is tested, and where:

| Rule | Test |
|------|------|
| Profile validation (zod): bio over 500 characters, non-http(s) links, markup in text and URLs | `src/lib/domain/profile-input.test.ts` |
| Completeness scoring | `src/lib/domain/profile.test.ts` |
| Directory search and filters, pagination, URL parameters | `src/lib/domain/directory.test.ts` |
| Scripts in name, title, company or bio show as plain text; only http(s) links render | `src/components/profile/profile-card.test.tsx` |
| Directory and profile reads go through `attendee_directory`; no email or badge code is selected; `attendees` is read only for the user's own rows (allow-list) | `src/lib/attendee/data-access.test.ts` |
| Photo checks: type by content (magic bytes, not the extension), over 2 MB rejected on the server | `profile-input.test.ts` (`checkPhoto`), used by `uploadPhoto`; the bucket also limits size and types |
| `attendee_directory` never returns email, hidden, removed or other-event people; no updating another attendee; own group, status, event, email, badge code and user cannot be changed (`42501` = HTTP 403, nothing changes); outsiders cannot read photos | `supabase/tests/profiles_security.test.sql` (plus `directory.test.sql`, `profile_photos.test.sql`) |
| Hidden attendees are not listed in the directory or found by its search for anyone but organizers and themselves, also not for people who share a meeting with them; the meeting, chat and profile from the meeting keep working (bug #92) | `supabase/tests/directory.test.sql`, `src/lib/attendee/data-access.test.ts`, `e2e/safety.spec.ts` step 5b |
| Join the seed event, complete a profile, find another attendee, open their profile (375px and 1440px) | `e2e/profile-directory.spec.ts` (Playwright) |

### Fixes found while testing (migration `20261209125225_profile_limits.sql`)

- **Bio length was 1000 in the database but 500 in the app.** A direct API request could store a longer bio than the form allows. The database now enforces 500 (`NOT VALID`: older rows are left alone, every new or changed row is checked).
- **`photo_path` could point into another attendee's folder.** An attendee could write someone else's photo path to their own row and show that photo as theirs. Trigger `attendees_photo_path_guard` requires `<event_id>/<attendee_id>/<file>` for API callers (`anon`/`authenticated`); seeds and server-side maintenance are not affected.
- **Link URLs with markup characters** (`<`, `>`, `"`, `'`, backtick, backslash) are now rejected by `normalizeLinkUrl` instead of being stored as typed.

Each fix has a test that fails without it (`profiles_security.test.sql` sections 6 and 6b; `profile-input.test.ts` "scripts and markup in profile text").

### Running the end-to-end test

```bash
npm run db:start          # local Supabase with the demo seed (needs Docker)
npm run db:status         # put the API URL and anon key into .env.local (see .env.example)
npm run test:e2e          # starts `next dev` if nothing listens on :3000
```

It signs in as the seed user "Sample Attendee 11" (`attendee11@example.ph`, invited, not yet joined) with the sign-in code from Mailpit (`E2E_MAILPIT_URL`, default `http://127.0.0.1:54324`), so no real email is involved. `E2E_BASE_URL` points it at an app that is already running. It is not part of `npm test` or CI because it needs the database stack. It can be re-run: joining again changes nothing.

### Rule

Do not read `networking.attendees` from app code except for the signed-in user's own rows. Add a new read to the allow-list in `data-access.test.ts` only after checking that it selects no email, badge code or user id.

## NET-02-4: UX and accessibility pass

- **Directory layout.** At 375 px: a search box with a Search button, a **Filters** button (shows how many filters are set) that opens a sheet with company, group, tag and "tag as", and one card per row. From 1024 px the search and all filters are a column beside the results; the grid has two columns at 1440 px (three from 1700 px). Both are plain GET forms, so the URL stays shareable; the sheet needs JavaScript to open (the search box works without it). Components: `directory-filters.tsx` (fields, side panel, search bar) and `directory-filter-sheet.tsx`. `activeFilterCount()` in `src/lib/domain/directory.ts` feeds the button.
- **Empty states** say what to do: "No one matches these filters" (Clear filters), "No one to show yet" (Complete your profile), and the join prompts on `/profile` and `/directory`.
- **Photo.** `photo-form.tsx` shows a preview of the chosen file, a busy button and `aria-busy` while uploading, and explains problems before sending (`checkPhotoSelection()` in `profile-input.ts`: type, size with the file's actual size). The server still checks the content (`checkPhoto`). The avatar always has initials as its fallback, so a missing or unloadable image never shows as broken.
- **Profile form.** Every field has a visible label ("Display name (required)", "Link 1 label", "Link 1 web address"). Keyboard: Tab order follows the screen; "Add link" moves the focus to the new row, "Remove link" returns it to "Add link", and a failed save focuses the first invalid field.
- **Fixes found on the way:** the app-shell user menu button's accessible name did not contain its visible text (axe `label-content-name-mismatch`, serious, on every page); the profile detail page had no `h1` (the name is now the `h1`, tag titles `h2`); a long unbroken word in the bio stretched the profile page to several thousand pixels at 375 px (grid columns are now `minmax(0, …)` and the textarea `max-w-full`); company names were cut off on phone cards (now wrap).
- **axe.** Result on join, profile, directory (with and without results, filter sheet open), profile detail, and the profile form with errors, a photo preview and a photo error, at 375 px and 1440 px: 0 critical, 0 serious (and 0 moderate/minor). axe-core is MPL-2.0, outside this project's licence list, so it is not a dependency. `e2e/a11y.spec.ts` loads it from `AXE_CORE_PATH` and is skipped otherwise:

  ```bash
  mkdir /tmp/axe && cd /tmp/axe && npm init -y && npm i axe-core
  AXE_CORE_PATH=/tmp/axe/node_modules/axe-core/axe.min.js npm run test:e2e -- e2e/a11y.spec.ts
  ```
- **Tests.** `e2e/polish.spec.ts` (layout at both widths, empty state, photo preview/loading/error/initials fallback, keyboard-only profile form, no horizontal overflow); unit tests for `activeFilterCount` and `checkPhotoSelection`. No migration.

## NET-02-5: blocking and reporting (stretch)

Builds on NET-02-4. What the database already did (tables `attendee_blocks` / `attendee_reports`, `_is_blocked_between` in visibility, meeting requests, accepting, messaging and badge contacts) is unchanged; this stage adds the screens and closes four gaps.

### Screens

| Screen | What it does |
|---|---|
| `/directory/<id>` → **Safety** card | **Block** (confirm dialog: what changes, the person is not told) and **Report** (reason as radio buttons, optional note with a counter, "the person is not told"). After a report the dialog confirms and mentions that blocking is also possible. Not shown on your own profile. |
| `/profile/blocked` (link on `/profile`) | The attendee's Blocked list for the current event with **Unblock**; empty state points to the directory. A status line confirms "Blocked." / "Unblocked.". |
| `/organize/reports` | Organizer review queue: event picker, filter tabs with counts, a card per report (reported person, reporter, reason, note, time in the event's time zone), **Dismiss** / **Mark actioned** with an optional note and "Also remove from the event" (actioned only). Reviewed reports show status, time and the organizer note. Nav entry "Reports" was already in `src/config/navigation.ts`. |

### Database (migration `20261210075739_block_report_review.sql`)

- **Reports are private to organizers.** The old policy let the reporter read their own report back, which would also expose an organizer's internal note. The select policy is now `can_manage_event(event_id) or is_admin()` (platform admins stay read-only). Attendees can still insert their own report (status `open`, no review fields) and nothing else.
- **One open report per reporter and person** (`attendee_reports_one_open_per_pair`, partial unique index): a second report is a `23505`, shown as "You already reported this person". Once the first is reviewed, a new report is possible.
- **`my_blocked_attendees(p_event)`**: SECURITY DEFINER, answers only for the caller's own attendee row (`my_attendee_id`), returns name, company, title and date, never an email.
- **`review_attendee_report(p_report, p_status, p_note, p_remove_attendee)`**: SECURITY DEFINER; locks the report; `NW005` for a missing report or one the caller does not manage (the same answer, so ids are not probed), `22023` for a bad status, removal without `actioned` or a note over 2000, `NW013` if already reviewed. Updates status and note (the existing trigger sets `reviewed_by` / `reviewed_at`), optionally sets `attendees.status = 'removed'`, writes `audit_log`. New error code **NW013** is in `src/lib/domain/errors.ts` (+ test) and the README table.

### Design notes

- **The reported person is never told.** Reporting inserts one row and nothing else (no outbox email, no audit row, no message); the tests check this. Blocking is equally silent, and the blocked person's own `attendee_blocks` select returns nothing.
- **Recommendations and messages screens belong to NET-04 and NET-07** and are still placeholders. Blocks are enforced where those screens will read from (`_attendee_visible_to` feeds `attendee_directory` and the recommendation views; `can_message` gates chat), and `block_report.test.sql` proves it at that level.
- **Forms and React 19.** Passing a Server Action to `<form action>` makes React reset the form when the action ends, which un-checked the chosen reason after a server error. The report and review forms therefore submit through `onSubmit` + `startTransition(formAction(FormData))` and keep their fields in state.
- **Data access.** The review queue reads `attendees` for names (id, name, company, title, status; no email) in `src/lib/organizer/reports.ts`, organizer-only like `invites.ts`; `data-access.test.ts` allows exactly that one read and checks the select list.
- `src/components/ui/dialog.tsx` is the shadcn Dialog (Radix, already installed).

### What the tests cover

| Rule | Test |
|---|---|
| Block works in both directions: each leaves the other's directory and tags; no meeting request either way; no chat even with an accepted meeting; only the blocker blocks/unblocks; no self-block | `block_report.test.sql` (sections "Blocking works in both directions", "A block also stops messaging", "Only the blocker...") |
| Unblocking restores directory visibility for both; the Blocked list returns only your own blocks, no email, empty for non-attendees and other events | `block_report.test.sql` ("The Blocked list and unblocking") |
| Attendees (reporter, reported, bystanders) read 0 reports; other organizations 0; platform admin reads but cannot write; insert rules (own reporter, open, no note, valid reason, not self, one open per pair); no outbox/audit/message on report | `block_report.test.sql` ("Reports: attendees write, only organizers read") |
| Review: dismiss, actioned, actioned + remove (leaves the directory), audit log, NW003/NW005/NW013/22023, attendee/reporter/other org/platform admin cannot review, anon denied, content immutable | `block_report.test.sql` ("Organizer review") |
| Input validation (reasons, note trimming and limit, removal only with actioned, status filter) | `src/lib/domain/reports.test.ts` |
| Block, unblock, both directions, report, duplicate report, organizer dismiss, removal tick, attendees locked out of the queue (375px and 1440px) | `e2e/block-report.spec.ts` |
| axe: block dialog, report dialog (empty and filled), Blocked list (empty and with a person), review queue (open, remove ticked, empty tab), profile detail with the Safety card | `e2e/a11y-safety.spec.ts` (`AXE_CORE_PATH`, see NET-02-4) |

### Found while testing

- After a server error the report dialog un-checked the chosen reason (React form reset); fixed by posting through `onSubmit` and keeping the fields in state. `block-report.spec.ts` checks that the choice survives.
- axe read half-faded dialog colors as a contrast problem; the axe helpers now wait for animations to finish before scanning.
