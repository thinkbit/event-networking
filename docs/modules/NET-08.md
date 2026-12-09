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

## Stage 2: Complete (NET-08-2)

### Screens
| Route | Who | What |
|---|---|---|
| `/organize/meetings` | any org role | Meetings table of one event (`?event=<uuid>`): filters by **day**, **status**, **location** and **attendee group** (either attendee of the meeting), 25 per page (`&page=n`). Times are shown in the event time zone. **Held** / **No-show** buttons per row. Empty (no meetings, no match, page past the end), loading (`loading.tsx`) and error (`error.tsx`, plus an inline message when the list or the filter lists fail) states. |
| CSV exports (panel at the bottom of `/organize/meetings`) | owner, admin | Download **attendees**, **meetings** and **feedback** as CSV. Staff see a note instead of the buttons. |
| `POST /organize/meetings/export/<attendees\|meetings\|feedback>` (form field `event`) | owner, admin | The download itself. POST (not GET) because every export writes an audit row, so a link or prefetch must not trigger it. Rejects cross-site posts, unknown kinds (`messages` and `contacts` do not exist), bad ids; staff, attendees and other organizations get 403. |
| `/organize` | any org role | Unchanged, plus a "Meetings & exports" link. Marking a meeting revalidates it, and the figures read the same `meetings` table, so held / booked update at once. |

### Rules
- **Marking.** `canMarkOutcome()` / `outcomeOptions()` (`src/lib/domain/meetings.ts`): scheduled → held or no_show, corrections held ↔ no_show; a cancelled meeting cannot be marked; marking the current outcome again is a no-op. Any org role may mark (staff run the event day). Server action `markMeetingOutcome` (zod) in `src/app/(app)/organize/meetings/actions.ts`.
- **Query string** is validated on the server (`parseMeetingsQuery`): each field on its own, invalid values are ignored (shown as "all"). An `?event=` that is not one of your organizations' events is a 403.
- **CSV** (`src/lib/domain/csv.ts`, `exports.ts`): RFC 4180 (CRLF, quoting), UTF-8 with a byte order mark so Excel reads accents, cells starting with `= + - @` are prefixed with `'` (spreadsheet formula injection). Every timestamp is written in the event time zone: the header says it (`Start (Asia/Manila)`) and so does a `Time zone` column. A file with no rows still has its header. File name: `<event-name>-<kind>-<yyyy-mm-dd>.csv`.
- **What is in the files.** Attendees: name, email, company, job title, group, status, visibility, joined at. Meetings: day, start/end, location, status, booked via (`request` / `organizer`), both attendees with email, company and group. Feedback: meeting, who rated, the other attendee, useful, happened, note. **Never**: chat messages, contacts or contact notes, badge codes, user ids. Only the selected event's rows.

### Database (`20261209122933_organizer_meetings_exports.sql`, no new tables, so no new RLS policies)
All five are SECURITY DEFINER with `search_path = ''`, check the caller first, `revoke ... from public, anon`, `grant ... to authenticated`. Unknown and foreign ids answer the same way (`NW003`).
| Function | Who | Does |
|---|---|---|
| `event_meetings(event, day, status, location, group, limit, offset)` | any org role | Filtered, ordered (start time, table), paged rows with names, companies, group names; `total_count` on every row. Unknown status → `22023`. Limit is clamped to 1-200. |
| `mark_meeting_outcome(meeting, 'held' \| 'no_show')` | any org role | Updates the status and writes an audit row `meeting.held` / `meeting.no_show` with the old and new status. Cancelled → `NW004`; other outcome values → `22023`. |
| `export_attendees(event)`, `export_meetings(event)`, `export_feedback(event)` | owner, admin | Return the CSV rows and, in the same transaction, write an audit row `export.attendees` / `export.meetings` / `export.feedback` (actor, org, event, `after = {rows, time_zone}`; never the exported data). A refused call writes nothing. |

"Day" is `meeting_windows.day` of the meeting's slot, as on the dashboard. `supabase/seed.sql` now also holds two fake feedback rows (first accepted meeting) so the feedback export has data locally.

### Tests
- SQL `supabase/tests/organizer_meetings.test.sql` (86 checks): every filter alone and combined, pagination and clamping, status validation, outcomes and corrections, the audit rows, dashboard follow-up, cancelled meetings, exports (rows, time zone, no badge codes / messages / contact notes, one audit row per call, other events and organizations isolated), and who is refused (staff for exports, attendees, other orgs, platform admins, anon).
- Unit: `src/lib/domain/csv.test.ts`, `meetings.test.ts`, `exports.test.ts`; components `src/components/meetings/meetings.test.tsx`; the download route `src/app/(app)/organize/meetings/export/[kind]/route.test.ts` (headers, BOM, 401/403/404/400, cross-site, staff refused before any data is read).

### Not in this stage
Per-attendee no-show reports, sponsor leads and other exports (later NET-08 stages).
