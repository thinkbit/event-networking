# NET-02 Profiles & directory

Notes per stage. The profile and join screens (NET-02-1) are described in README "Profiles and join (NET-02-1)".

## NET-02-2: Directory and visibility

- **`/directory`** lists the current event's attendees from `attendee_directory` (name, title, company, photo, group; never an email). Search (name, company, title; every word must match, accents and case ignored) and the company / group / tag filters are a plain GET form, combine with AND and live in the URL (`?q=&company=&group=&tag=&page=`); "Clear filters" restores the full list. The logic is `src/lib/domain/directory.ts` (`filterDirectory`, `parseDirectoryParams`, `paginate`); reads are in `src/lib/attendee/directory.ts`. Filter values are applied in memory to what RLS returned, so nothing is interpolated into a query.
- **`/directory/<attendee id>`** shows bio, links, group and tags (interests, offers, looking for). The id must belong to the **current** event and be visible to the caller, otherwise it is a 404 (other event, hidden attendee and unknown id look the same). **Request meeting** appears when `can_request_meeting(me, them)` is true (group rules, blocks, event open) and links to `/requests?to=<id>` (built in NET-06).
- **Visibility** is set on `/profile` ("Who can see my profile"): `everyone`, `matches` or `hidden`. It is applied by the database (`can_see_attendee`), so directory, tags, photos and profile pages all follow it. Organizers always see everyone; people who already share a meeting request or meeting with the attendee still see them (agenda and chat need it).
- Every page under `(app)` has a loading skeleton (`loading.tsx`) and an error screen with retry (`error.tsx`); `/directory` has its own skeleton and empty / no-results states.
- No new migration. Tests: `supabase/tests/directory.test.sql`.
