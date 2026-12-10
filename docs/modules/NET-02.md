# NET-02 Profiles & directory

Notes per stage. The profile and join screens (NET-02-1) are described in README "Profiles and join (NET-02-1)".

## NET-02-2: Directory and visibility

- **`/directory`** lists the current event's attendees from `attendee_directory` (name, title, company, photo, group; never an email). Search (name, company, title; every word must match, accents and case ignored) and the company / group / tag filters are a plain GET form, combine with AND and live in the URL (`?q=&company=&group=&tag=&page=`); "Clear filters" restores the full list. The logic is `src/lib/domain/directory.ts` (`filterDirectory`, `parseDirectoryParams`, `paginate`); reads are in `src/lib/attendee/directory.ts`. Filter values are applied in memory to what RLS returned, so nothing is interpolated into a query.
- **`/directory/<attendee id>`** shows bio, links, group and tags (interests, offers, looking for). The id must belong to the **current** event and be visible to the caller, otherwise it is a 404 (other event, hidden attendee and unknown id look the same). **Request meeting** appears when `can_request_meeting(me, them)` is true (group rules, blocks, event open) and links to `/requests?to=<id>` (built in NET-06).
- **Visibility** is set on `/profile` ("Who can see my profile"): `everyone`, `matches` or `hidden`. It is applied by the database (`can_see_attendee`), so directory, tags, photos and profile pages all follow it. Organizers always see everyone; people who already share a meeting request or meeting with the attendee still see them (agenda and chat need it).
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
