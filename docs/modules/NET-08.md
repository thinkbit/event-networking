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

## Stage 3: Test (NET-08-3)

Tests and a security pass over what NET-08-1 and NET-08-2 merged. One migration (`export_paging`, no new tables, so no new policies) and six small fixes, each with a test that fails without it.

### Who may do what (checked on the server, every time)
| Entry point | Role check in the app | Role check in the database |
|---|---|---|
| `/organize` (dashboard) | layout + page: `requireOrganizer()`; an `?event=` outside your organizations is a 403 | `event_dashboard`: `can_manage_event` (NW003) |
| `/organize/meetings` | layout + page: `requireOrganizer()`; `resolveOrganizerEvent()` 403s foreign events | `event_meetings`: any org role of the event's organization |
| `markMeetingOutcome` (server action) | `requireOrganizer()` first, then zod on `meetingId` (uuid) and `status` (`held` / `no_show` only) | `mark_meeting_outcome`: any org role, NW003 / NW004 |
| `POST /organize/meetings/export/<kind>` | signed in, organizer, **owner or admin of that event's organization** (staff get 403 before any data is read), same-origin only, kind and event id validated | `export_*`: `has_org_role(owner, admin)` (NW003) |

Staff run the event day (view meetings, mark held / no-show) but cannot export: the files contain email addresses. Platform admins and attendees get nothing here. `src/app/(app)/organize/security-guard.test.ts` scans the source so a new server action or route under `/organize` cannot ship without a role check, and no page prints raw error text.

### Large events: exports are paged and streamed
The Data API returns at most `max_rows` (1,000, `supabase/config.jsonc`) rows per call, so the NET-08-2 exports, which asked for every row in one call, would have been **cut off at 1,000 rows without any error** (checked against the local stack: one REST call on a 5,012-attendee event returns 1,000 rows).
- `export_attendees / export_meetings / export_feedback (event, p_limit default 1000, p_offset default 0)`: a page of at most 1,000 rows in a total order (ends with the row id, so pages never overlap or skip). The audit row is written by the page at offset 0 only, with the total row count: **one export = one audit row**. A refused call (any page) writes nothing.
- The route reads page after page (`offset += rows received`, until an empty page, so it also works if the API is set to return fewer rows) and **streams** the CSV: the header and first page are ready before the response starts, so a refused export is a clean status code; a page that fails later errors the stream, so the browser shows a failed download instead of a file that looks complete but is cut short.
- Measured: 5,012 attendees (5,000 added to the seed event) export in 6 calls in about 25 ms in the database and 1.3 s through the running app (signed in, real PostgREST); 2,002 meetings and 1,002 feedback rows in under 0.3 s.

### Fixes in this stage (each has a test that fails without it)
| Bug | Fix | Test |
|---|---|---|
| Exports truncated at 1,000 rows (above) | Paged RPCs + streaming route | `organizer_dashboard_security.test.sql` (5,012 / 2,002 / 1,002 rows, one audit row each, page clamping); `route.test.ts` "large exports" (5,000 rows, API cap 1,000 and 300, mid-stream failure) |
| `Origin: null` (sandboxed frames) or any non-URL `Origin` made the export route throw (`new URL()`), a 500 instead of a refusal | Unparseable origin = cross-site (403); also refuses `Sec-Fetch-Site: cross-site / same-site` | `route.test.ts` "hostile and broken requests" |
| An error thrown while looking up the organizer (not returned) escaped the export route | Whole handler wrapped; every failure is a fixed plain-text message, the log has the error class name only | `route.test.ts` "errors never leak internals" |
| `markMeetingOutcome` let a thrown error (network, cookies) escape | Caught, fixed message | `actions.test.ts` |
| The meetings table could widen the whole page on a phone: the hidden per-row status messages (`sr-only`, absolutely positioned) sat at the far right of the 760 px table and escaped its scroll box, so the page scrolled sideways at 375 px and the export buttons could not be tapped | The table wrapper is `relative` | `meetings.test.tsx` "layout"; the Playwright test asserts the page does not scroll sideways at 375 and 1440 px |
| `export_*` ordered by name and email only | Ordered by id as the last key (needed for stable pages) | the paging checks above |

No large bug was found, so no bug issue was opened.

### Tests added
- **Database** `supabase/tests/organizer_dashboard_security.test.sql` (43 checks): the other organization's owner reads nothing of event 1 (meetings, participants, feedback, attendees, requests, audit log) and is refused every RPC (dashboard, meetings, all three exports on every page, marking); refused attempts write no audit rows; staff view but cannot export; an org admin can; the 5,000-attendee / 2,000-meeting / 1,000-feedback event exports once per row, in time, with one audit row each; dashboard and meetings page stay fast on it; audit rows hold only the row count and time zone.
- **Dashboard figures against the seed counts** (already in place, not repeated): `supabase/tests/dashboard.test.sql` (10 joined, 5 requests, 2 accepted, 2 booked, 0 held, per day, profile completeness, statuses), `src/lib/domain/dashboard.test.ts`, and `authorization.test.tsx` renders the page from the seed rows ("Attendees joined 10", "Acceptance rate 40%").
- **CSV injection**: `csv.test.ts` (cells), `exports.test.ts` (attendees, meetings and feedback files with `=`, `+`, `-`, `@`), `route.test.ts` (the downloaded file).
- **Server code** (Vitest): `meetings/actions.test.ts`, `meetings/export/[kind]/route.test.ts`, `organize/authorization.test.tsx` (dashboard and meetings page), `lib/meetings/event.test.ts`, `organize/security-guard.test.ts`.
- **End to end** `e2e/organizer-dashboard.spec.ts` (Playwright, 375 and 1440 px): Sample Organizer 01 signs in, opens the dashboard (figures), opens the meetings table from it, filters it, downloads the meetings CSV (BOM, header with `Start (Asia/Manila)` and `Time zone`, both seed meetings, nothing from the other organization's event); an organizer of the other organization gets 403 on the export and on the page. It changes no data. Run it as described in `docs/modules/NET-02.md` (local stack after `npm run db:reset`, `.env.local`, Mailpit); it is not part of CI.
