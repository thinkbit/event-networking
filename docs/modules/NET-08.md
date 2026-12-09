# NET-08 Organizer dashboard

## Stage 1: Core (NET-08-1)

`/organize` shows, for one event, the figures an organizer needs on the day: attendees joined, profiles completed, requests sent, acceptance rate, meetings booked and meetings held, for **all days** or **one event day** (`?event=<uuid>&day=YYYY-MM-DD`; the event picker and day filter are plain links). The page lists only events of the organizations where you hold an org role; an `?event=` you do not manage is a 403.

The counting happens in the database: `networking.event_dashboard(p_event)` (migration `20261209085000_event_dashboard.sql`) returns one row for all days (`day is null`) and one row per event day, so no attendee, request or meeting row is loaded into the browser. Callers must manage the event (`can_manage_event`), otherwise `NW003`. `anon` has no execute grant. The function adds no table, so there are no new RLS policies. `src/lib/domain/dashboard.ts` validates the rows (zod) and derives the rates; `src/lib/dashboard/input.ts` validates the query string.

| Figure | Definition (per selected day) |
|---|---|
| Attendees joined | Joined attendees whose `joined_at` is on or before that day (event time zone); all days = every joined attendee |
| Profiles completed | Of those attendees, how many have a complete profile today (same 8 items as `profileCompleteness()`; completeness has no history) |
| Requests sent | `meeting_requests` (any status) for a slot of that day |
| Acceptance rate | accepted requests / requests sent; "–" when none were sent |
| Meetings booked | Meetings in a slot of that day that are not `cancelled` |
| Meetings held | Of those, status `held` |

"Day" for requests and meetings is the `meeting_windows.day` of the slot. Checks: `supabase/tests/dashboard.test.sql` (seed figures, time-zone day edges, the 8 profile items, statuses, access) and `src/lib/domain/dashboard.test.ts`.
