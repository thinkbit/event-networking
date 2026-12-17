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
- **What is in the files.** Attendees: name, email, company, job title, group, status, visibility, joined at. Meetings: day, start/end, location, status, booked via (`request` / `organizer`), both attendees with email, company and group. Feedback (changed in NET-07-5, aggregates only): one line per event day with meetings ended, held, no-show, not marked yet and the number of ratings given; **no** rater, email, note or useful / not useful split, because feedback is private to the attendee who gave it. **Never**: chat messages, contacts or contact notes, badge codes, user ids. Only the selected event's rows.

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
- Measured: 5,012 attendees (5,000 added to the seed event) export in 6 calls in about 25 ms in the database and 1.3 s through the running app (signed in, real PostgREST); 2,002 meetings in under 0.3 s (the feedback export is one line per day since NET-07-5, so it no longer pages in practice).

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

## Stage 4: Polish (NET-08-4)

A UX and accessibility pass over the dashboard, the meetings table and the exports, checked at 375 px and 1440 px. No SQL changes (no migration, no new tables or policies).

### What changed
| Area | Change |
|---|---|
| Numbers | `src/lib/domain/numbers.ts`: counts have thousands separators ("5,012"); percentages always have one decimal ("62.5%", "40.0%"). A rounded percentage never overstates: below 100% it caps at 99.9%, above 0% it floors at 0.1%. Used by the figures, the day table, the chart and the pagination ("Showing 1,001–1,025 of 2,002 meetings"). |
| Figures | The KPI list is a real description list (`dl` > card > `dt`, `dd`, hint) in one column on a phone, two from 420 px, three from 1024 px. Hints say what the number is of ("2 of 5 requests accepted"). |
| Chart | New "Meetings by day" bars (`day-chart.tsx`). Not colour alone: booked is an outlined bar, held is a solid bar, every bar has a text label and its number, and the bars are hidden from screen readers because the table below has the same figures. A day with no meetings says "No meetings". |
| Tables | `ScrollRegion` wraps the day table and the meetings table: it scrolls sideways inside its own card, can be reached with Tab (focus ring) and has a name. The page never scrolls sideways. |
| Wording and components | The dashboard uses the same event picker as the meetings page. The column "Mark as" is now "Outcome". Export names are headings and each button points to its description (`aria-describedby`). |
| Focus | After marking a meeting held or no-show, the button disappears; focus moves to the status message so keyboard users are not dropped at the top of the page. |
| Shared shell | The user-menu button had a visible name (initials) that did not match its accessible name (axe `label-content-name-mismatch`, serious). It now has a screen-reader-only "Open user menu for <name>" and the initials are hidden from assistive technology. |

### Accessibility check (axe)
`e2e/organizer-accessibility.spec.ts` runs axe (WCAG 2.0/2.1/2.2 A and AA plus best practices) on the dashboard (all days and one day), the meetings table with the exports, and the empty "no match" state, at 375 and 1440 px, and fails on any critical or serious issue. Result: none. The first run found 4 serious ones (description list structure x2, scrollable tables not focusable, user-menu name), all fixed above. A second test asserts the layout: figure cards in 1 column at 375 px and 3 at 1440 px, the page does not scroll sideways, the meetings table scrolls inside its card at 375 px, and the card is keyboard-focusable with a visible ring.

**Licence note:** axe-core is MPL-2.0, which is not on the MIT / Apache / BSD / ISC list. It is **not** added to `package.json`; the test loads the copy that is already installed as a dependency of `eslint-plugin-jsx-a11y` (through `eslint-config-next`) and injects it into the page under test. Nothing is shipped to users. Like the other Playwright tests it needs the local stack and is not run by CI.

### Tests
`numbers.test.ts`, `dashboard.test.ts` (one decimal), `dashboard.test.tsx` (figures, separators, chart text, scroll region), `meetings.test.tsx` (scroll region, "Outcome", pagination, export descriptions, focus after marking), `authorization.test.tsx` ("40.0%"), and the two Playwright tests above.

## Stage 5: Stretch, sponsor lead reports (NET-08-5)

For each sponsor or exhibitor: the attendees they **met or scanned**, with the notes they **chose to share**, as a CSV. One migration (`sponsor_leads`), no new table (so no new policy), one new column (`contacts.note_shared`).

### Who is a sponsor, what is a lead
- **Sponsor / exhibitor** = a *joined* attendee in an attendee group named Sponsor(s) or Exhibitor(s), any case (`networking._is_sponsor_group()`, mirrored by `isSponsorGroupName()`). Groups have no type column, so the name decides; a group with any other name ("Gold Partners") is not a sponsor group..
- **Lead** = a person the sponsor **scanned** (a contact with `source = 'qr'`, saved by `save_contact_by_badge()`) or **met** (the other attendee of a meeting with the sponsor whose status is `held`). Both is "Scanned and met", shown once. A scheduled, no-show or cancelled meeting is not a lead. Someone with a block either way, a person who has not joined, and the sponsor themself are left out.

### Notes: only when the sponsor chose to share
`contacts.note` stays private to its owner. `contacts.note_shared` (default `false`) is the owner's choice to put that one note into their lead report and CSV.
- The sponsor sets it on their own contact row (RLS `contacts_update_owner`; the guard trigger only protects the identity columns). Nobody else can: another attendee's update matches no row.
- **Changing the note text switches sharing off again** (a trigger), unless the same update sets `note_shared` explicitly: a new text was never agreed to be shared. This also covers a second QR scan that replaces the note. An empty note is never shared.
- The report shows the note only when shared; for everyone else it shows "No note shared". The private text never leaves the `contacts` table (`_sponsor_leads()` returns it only when `note_shared`).

### Screens
| Route | Who | What |
|---|---|---|
| `/organize/leads` | any org role | Sponsors and exhibitors of the event (`?event=`) with leads, scanned, met and shared-note counts; "Open report" per sponsor. Empty state explains the group names. |
| `/organize/leads/<attendee id>` | any org role (CSV: owner/admin) | One sponsor's leads, 25 per page (`?page=`): name, job title, company, how met, shared note. **Download CSV** for owners and admins (staff see a note instead). An id that is not a sponsor of this event is a 404, another organization's event a 403. |
| `POST /organize/leads/export` (fields `event`, `sponsor`) | owner, admin | The CSV: `Name, Job title, Company, How met, Shared note`; UTF-8 with BOM, formula-safe cells, streamed in pages of 1,000. POST, same-origin only, one audit row (`export.sponsor_leads`). |
| `/leads` ("My leads", attendee area) | the sponsor | Their own leads, their own notes (private unless shared) with a **Share note / Stop sharing** switch per contact, and **Download CSV** of their own list. Others see "Lead lists are for sponsors and exhibitors". |
| `POST /leads/export` (field `event`) | the sponsor | Their own CSV. The route sends **no sponsor id**: the database resolves "me" from the session, so there is no way to ask for another sponsor's list. |

Never in a report or file: email addresses, badge codes, user ids, chat messages, a note that was not shared. The CSV has exactly five columns.

### Database (`supabase/migrations/*_sponsor_leads.sql`)
| Function | Who (else `NW003`) | Does |
|---|---|---|
| `sponsor_lead_summary(event)` | any org role of the event's organization | Every sponsor with `leads`, `scanned`, `met`, `shared_notes`. |
| `sponsor_leads(event, sponsor?, limit, offset)` | org role of the event, **or the sponsor themself** (`sponsor` null = me) | One page of leads and the `total`. An organizer naming an attendee who is not a sponsor of this event gets `22023`. |
| `export_sponsor_leads(event, sponsor?, limit, offset)` | owner/admin of the organization, **or the sponsor themself** | The CSV rows. The page at offset 0 writes one `audit_log` row (`rows`, `shared_notes`, `by` = organizer or sponsor, target = the sponsor). |
| `_sponsor_leads`, `_sponsor_leads_access`, `_is_sponsor_group` | not granted to clients | The lead query, the access rule and the group rule, in one place each. |

A sponsor can never read another sponsor's list (an attendee naming someone else is not an organizer, so `NW003`); a platform admin without an org role, another organization's owner and `anon` get nothing.

### Tests added
- **Database** `supabase/tests/sponsor_leads.test.sql` (75 checks): what a lead is (scanned, held meeting, both, scheduled / no-show / blocked excluded, paging and total); notes (shared appears, private does not, text change turns sharing off, empty never shared, only the owner can change it, a second scan resets it); **who can read each sponsor's leads** (other organization, staff, owner, platform admin, a buyer, sponsor 05 vs sponsor 10, anon, internals not callable, bad targets, unknown or foreign events); the audit row (one per export, `by`, no names or notes); no email, badge or user column in any function; the sponsor group rule (renames, not joined). A mutation (sharing check removed) makes it fail.
- **Vitest**: `leads.test.ts` (rows, query, CSV, file name), both export routes (`route.test.ts`: roles, cross-site, paging, mid-stream failure, no leaks, "own list ignores a sponsor id"), `actions.test.ts` (`setNoteShared`), the pages (`authorization.test.tsx`, `leads/page.test.tsx`), the components, and source guards (`organize/security-guard.test.ts` now covers the new files, `leads/security-guard.test.ts`).
- **End to end** `e2e/sponsor-leads.spec.ts` (an owner opens the list and report and downloads a CSV with the shared note and no email; staff cannot download; another organization gets 403; a sponsor shares and unshares a note and downloads only their own list; a buyer gets nothing) and `e2e/sponsor-leads-accessibility.spec.ts` (**axe on every new screen at 375 and 1440 px: no critical or serious issues**; tables scroll inside their card; the page never scrolls sideways). Same setup as the earlier specs (local stack, after `npm run db:reset`); the sharing test restores the seed.
- Seed: `supabase/seed.sql` adds three fake scanned contacts (Sample Attendee 05 and 10 are in the Sponsor group); no existing count changes.
