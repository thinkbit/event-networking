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
