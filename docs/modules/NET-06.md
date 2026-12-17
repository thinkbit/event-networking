# Meeting requests (NET-06)

## Stage 1: Core

Request, accept or decline a 1:1 meeting. Accepting books the slot and assigns a free table automatically; the database, not the app, guarantees nobody is double-booked.

### Screen: `/requests` ("Meeting requests")

- **Request a meeting** (`/requests?to=<attendee id>`, the **Request meeting** button on a profile): the free slots of the event, grouped by day and shown in the event time zone, as one-tap radio buttons, plus an optional message with a live counter (300 characters). Slots are free when neither person has a meeting or a blocked slot (`attendee_busy_slots`), you have not already asked this person for it, and it is not over. An unavailable person (group rules, block, closed event, hidden) shows an explanation instead of the form; no free slot shows an empty state.
- **Inbox**: requests you received, pending first. A pending one has **Accept** and **Decline**; accepted ones show the assigned table ("Meeting at Table 1"); a failed answer shows the reason (NW001, NW002, NW004) and the list refreshes.
- **Sent**: requests you sent with their status (pending, accepted, declined, expired).
- Both lists show a request as **Pending** to both people until it is answered. Every list is read with RLS (only requests you are part of), people come from `attendee_directory` (never an email).
- The accepted meeting's agenda, cancelling and rescheduling are later stages (`/agenda` stays a placeholder).

### Database (migration `20261210153000_meeting_requests_core.sql`)

No new tables, so no new RLS policies. The existing `meeting_requests` policies still apply: parties and organizers read, direct inserts need `can_request_meeting()` (42501 otherwise), updates are limited by the `meeting_requests_guard` trigger.

| Change | Detail |
|---|---|
| Message limit | `meeting_requests_message_length` is now `<= 300` (was 500), `NOT VALID` so an older longer row stays readable; new and changed rows are checked |
| `request_meeting(p_to_attendee, p_slot, p_message)` | The way the app sends a request. SECURITY DEFINER; the sender is always the caller's own joined attendee row in the slot's event. `NW003` not signed in, not joined, recipient unknown or in another event, yourself, group pair without a rule, blocked pair, hidden person; `NW005` unknown slot; `NW006` event not open; `22023` message over 300; `23505` the same pending request exists. A busy slot is **not** rejected here: accepting is the authority (the app only offers free slots). Trims the message, blank = null |
| `decline_meeting_request(p_request)` | Recipient only. `NW003` anyone else, `NW004` already answered, cancelled or expired, `NW005` unknown id |
| `accept_meeting_request(request_id)` | Same rules as before (`NW001` busy or blocked slot on either side, `NW002` no free table, `NW003`, `NW004`, `NW005`, `NW006`); now takes a per-slot advisory lock before locking the request |

Why the advisory lock: two people accepting different requests that share an attendee in one slot each held their own request row and then tried to expire the other's, which deadlocked (`40P01`) while the meeting insert waited on the other's unique index entry. Accepts in one slot now run one at a time; the second sees the first one's result (`NW004`, its request expired, or `NW001`). The unique indexes (`meetings_location_slot_key`, `meeting_participants_attendee_slot_key`) remain the final guarantee for writers that skip the lock, such as an organizer booking a meeting directly.

### Code
- `src/lib/domain/meeting-requests.ts`: zod input (`sendRequestInput`, `answerRequestInput`), `messageCharsLeft`, `requestErrorMessage`, `freeSlots`, `groupSlotsByDay`, `splitRequests` / `sortRequests`, `canAnswer`, `requestTimeLabel`.
- `src/lib/meetings/requests.ts`: server-only reads (`loadMyRequests`, `loadRecipient`, `loadFreeSlots`, `loadBusySlotIds`).
- `src/app/(app)/requests/actions.ts`: `sendRequest`, `acceptRequest`, `declineRequest` (server actions; every input is validated with zod first, the database answers the rest).
- `src/components/requests/`: `request-form.tsx`, `request-list.tsx`, `answer-buttons.tsx`.

### Tests
- Unit: `src/lib/domain/meeting-requests.test.ts`, `src/app/(app)/requests/actions.test.ts`, `src/components/requests/requests.test.tsx`.
- SQL: `supabase/tests/meeting_requests.test.sql` (61 checks: pending for both, 300/301 characters, NW001 for a blocked slot and for either side's meeting, NW002 with no or only reserved tables, NW003 for group rules, blocks, hidden people and other events, NW004 for answering twice, NW006, anon denied, the double-booking indexes).
- Concurrency: `supabase/tests/concurrency.sh` (run by `run.sh`): real parallel sessions, with a test-only trigger that slows one of them inside `accept_meeting_request()`. Two receivers accepting requests of one sender, one receiver accepting two requests, and an accept racing an organizer's direct booking each produce exactly one meeting; the loser gets `NW004` or `NW001`, never `40P01`.

### Not in this stage
Cancelling a request or meeting, agenda, rescheduling, request expiry and reminders, and the request e-mails (`outbox`) belong to later stages. Nothing is sent: `accept_meeting_request()` only queues its `meeting.accepted` row.

## Stage 2: Complete

Cancel a meeting, propose a new time, a personal agenda, status filters on the request lists and reminder rows in the outbox. Builds on stage 1 (`feat/net-06-1`).

### Screens
- **`/agenda` ("My agenda")**: the attendee's scheduled meetings **by day**, each with time (event time zone), table and the other person (links to their profile). **Cancel** (confirmation dialog) and **Propose new time** on every meeting. Meetings the other person cancelled (or you did) are listed under **Cancelled**. Empty state: no event / no meetings yet with links to Recommended and Meeting requests.
- **`/agenda/<meeting id>/reschedule`**: the free slots for both of you (the current slot and slots that are over are left out) plus an optional message. Nothing moves until the other person accepts. An unknown id, someone else's meeting or a cancelled one is a 404.
- **`/requests`**: Inbox and Sent now have **status filters** (All, Pending, Accepted, Declined, Cancelled, Expired, with counts; `?status=`, an invalid value means All). A **New time** badge marks a proposal and says where the meeting is now; the sender of a pending request can **Cancel request**. After accepting, the table is shown; a moved meeting points to the agenda.
- Every screen has a loading skeleton (`loading.tsx`), an error state with *Try again* (`error.tsx`) and empty states.

### Rules
- **Cancel** (`cancel_meeting`): either attendee, scheduled meetings only. The meeting becomes `cancelled`, which frees the slot and the table (the double-booking indexes cover scheduled meetings only). The other attendee sees it as cancelled (agenda and request list; the accepted request itself stays `accepted` so the organizer's acceptance numbers do not change), and gets a `meeting.cancelled` outbox row. Pending proposals for that meeting are cancelled. Errors `NW003` not an attendee, `NW004` not scheduled, `NW005` unknown.
- **Propose a new time** (`propose_new_time`): either attendee, scheduled meeting, open event, group rules and blocks still apply (`NW003`, `NW004`, `NW005`, `NW006`; `22023` same slot or message over 300). It creates a **new pending request from the proposer to the other attendee with `reschedules_meeting_id` set**. A newer proposal from the same person replaces their older pending one. The other attendee can accept, decline, or counter-propose.
- **Accept a proposal** (`accept_meeting_request`): the **same meeting is moved** to the new slot (no second meeting). Same checks as any accept (`NW001` busy or blocked slot, `NW002` no free table); the meeting keeps its table when that table is free in the new slot. Other pending proposals for that meeting are cancelled. The link cannot be forged: clients cannot insert or edit `reschedules_meeting_id` (insert policy and guard trigger), and accepting verifies the meeting belongs to exactly the two people of the request (`NW003`).
- **Reminders**: every accept (new meeting or move) writes a queued `meeting.reminder` outbox row **for each of the two attendees** (payload: meeting, other attendee, start and end, table), plus the sender's `meeting.accepted` / `meeting.rescheduled` row. Rows stay `queued`; **nothing is ever sent**.
- **Expired**: the database keeps `pending` for a request whose slot has passed (nothing sweeps it), so the lists show it as **Expired** (`effectiveStatus()` in `src/lib/domain/meeting-requests.ts`) without Accept or Decline, and the accept action refuses it (`NW004`). The accept RPC is deliberately not clock-dependent. Other pending requests for the same slot are expired by the database when one is accepted, as in stage 1.
- **Withdraw** (`cancel_meeting_request`): the sender of a pending request cancels it (`NW003`, `NW004`, `NW005`).
- Lock order is slot advisory lock, meeting row, request rows in every function, so cancelling, proposing and accepting cannot deadlock.

### Database (migration `20261210153500_meeting_requests_complete.sql`)
No new tables. New column `meeting_requests.reschedules_meeting_id` (composite FK to `meetings`, deleted with the meeting), the insert policy `meeting_requests_insert_sender` now requires it to be null, `meeting_requests_guard` treats it as immutable. New RPCs `cancel_meeting`, `propose_new_time`, `cancel_meeting_request`; `accept_meeting_request` replaced (moves, reminders).

### Code
- `src/lib/domain/meeting-requests.ts`: `effectiveStatus`, `slotHasPassed`, status filters (`parseStatusFilter`, `filterByStatus`, `statusCounts`, `requestsHref`), `proposeTimeInput`, `cancelMeetingInput`, `canWithdraw`. `src/lib/domain/agenda.ts`: `groupAgendaByDay`, `splitAgenda`.
- `src/lib/meetings/agenda.ts`, `src/lib/meetings/requests.ts`: server-only reads under RLS.
- `src/app/(app)/agenda/actions.ts` (`cancelMeeting`, `proposeNewTime`), `src/app/(app)/requests/actions.ts` (+ `cancelRequest`).
- `src/components/agenda/`, `src/components/requests/` (`slot-picker`, `message-field`, `reschedule-form`, `cancel-request-button`, `status-filter`).

### Tests
- Unit: `src/lib/domain/{meeting-requests,agenda}.test.ts`, `src/app/(app)/{requests,agenda}/actions.test.ts`, `src/components/{requests,agenda}/*.test.tsx`.
- SQL: `supabase/tests/meeting_complete.test.sql` (69 checks: cancel frees slot and table, either attendee, proposals move the meeting, link cannot be forged, NW001-NW006, reminders for both attendees and nothing sent).
- Concurrency: `supabase/tests/concurrency.sh` also races accepting a proposal against cancelling the meeting (either one slowed down): no deadlock, the meeting ends cancelled and both slots are free.

### Note for NET-08
`event_dashboard()` counts requests by status, so a proposal counts as a request sent (and accepted when accepted). Excluding rows with `reschedules_meeting_id` there is a NET-08 decision.

## Stage 3: Test

Tests and a security pass over everything merged for this module (stages 1 and 2). Builds on `feat/net-06-2`.

### What is proved, and where
| Claim | Test |
|---|---|
| Nobody has two scheduled meetings in one slot, and no table hosts two meetings in one slot, as database constraints (the violated index is named, in either attendee position, for a move too; a cancel frees both) | `supabase/tests/meeting_requests_security.test.sql` section 4 |
| ... even when two accepts for the same slot run at once | `supabase/tests/concurrency.sh` cases 1-3 and 6-7 (real parallel sessions): unrelated pairs and one table give one meeting and `NW002` for the loser, with several tables two meetings at two different tables, never `40P01` |
| An attendee cannot read or change requests and meetings they are not part of (stranger, attendee of another event, organizer of another organization, anon, platform admin read-only; select, update, delete, insert, forged sender, forged status, direct booking, outbox and audit rows) | `meeting_requests_security.test.sql` sections 1-3 |
| `NW001`, `NW002`, `NW003`, `NW004` from every entry point that can raise them | `meeting_requests_security.test.sql` section 5 (101 checks in the file; plus the per-feature checks of stages 1 and 2) |
| Nobody can accept their own request, accept for someone else, or choose the table | `meeting_requests_security.test.sql` sections 2-3: sender, stranger, organizer, platform admin all get `NW003`; table updates by participants fail with `42501`; no function takes a location or a sender as an argument |
| Every action validates with zod, then uses only its RPC, with exactly the documented arguments; forged form fields never reach the database; errors show only `errors.ts` messages | `src/app/(app)/requests/security.test.ts` (all six actions: `sendRequest`, `acceptRequest`, `declineRequest`, `cancelRequest`, `cancelMeeting`, `proposeNewTime`), `src/lib/domain/meeting-requests-security.test.ts` |
| Messages and names are plain text; scripts and HTML do not run | `src/components/requests/security.test.tsx` (the markup of a hostile text has exactly the structure of a harmless one), `e2e/meeting-requests.spec.ts` (nothing runs in a real browser, no dialog opens) |
| Main flow end to end | `e2e/meeting-requests.spec.ts`: 01 requests 04, 04 accepts, both agendas show the same time and table, 01 cancels (cleanup) |

### Security review of the module (findings)
- Authorization: every server action calls `requireUser()` first, then validates, then calls one RPC. The RPCs check the caller themselves (`NW003`); the pages sit behind the proxy, the `(app)` layout and `getActiveAttendance()`. Nothing relies on a client-side check alone. (Two server-side checks live only in the app and not in the database: a request for a slot that is over cannot be accepted by the action, see "Known gap" below.)
- Input: every id is a zod uuid, the message is trimmed and limited to 300 characters (code points, like the database); unknown form fields are dropped by zod and never forwarded.
- Output: user text is rendered as React text (no `dangerouslySetInnerHTML` anywhere in the module); messages keep line breaks with CSS only; names never build links or attributes except through escaped React props. Errors go through `requestErrorMessage()` / `errorMessage()`, which map anything unknown to "Something went wrong. Please try again."; the error screens show no error text.
- Reminders in the outbox carry e-mail addresses: attendees cannot read the outbox (tested).

### Bug fixed in this stage
- **`?result=` banner crashed or showed an empty banner** on `/requests` and `/agenda`: the notice text was read with `NOTICES[result]`, which also answers for inherited names. `/requests?result=__proto__` returned an object (React throws "Objects are not valid as a React child", the page showed its error screen), `?result=constructor` rendered an empty status banner. Both pages now use `noticeFor()` (own keys only). Tests: `noticeFor` in `meeting-requests-security.test.ts` and a guard in `requests/security.test.ts` that fails when either page goes back to `NOTICES[...]`. (The same lookup exists on `/profile/blocked` and `/organize/reports`, which belong to other modules.)

### Known gap (not fixed here)
The database does not look at the clock: `request_meeting`, `propose_new_time` and `accept_meeting_request` accept a slot whose time has passed when called directly (the pages and the accept action hide or refuse such slots). A clock rule in the RPCs also needs the seed (which accepts slots of Dec 10 2026 when it loads) and the tests to move to relative dates, so it is tracked in [#74](https://github.com/thinkbit/event-networking/issues/74) (NET-06-B01).

### Running them
```
bash supabase/tests/run.sh          # SQL checks + concurrency (throwaway Postgres 16)
npm test                            # unit tests
npm run test:e2e -- e2e/meeting-requests.spec.ts   # needs the local Supabase stack (docs/modules/NET-02.md)
```

## Stage 4: Polish

UX and accessibility pass over the whole module (request dialog, Inbox and Sent, agenda, cancel dialog, propose a new time) at 375 px and 1440 px, light and dark. No database change. Builds on `feat/net-06-3`.

### What changed
| Area | Change |
|---|---|
| Request dialog | Asking someone for a meeting (`/requests?to=<attendee id>`) is now a **dialog** over the Inbox and Sent lists (`RequestDialog`). It is never taller than the screen: title and description on top, **Cancel** and **Send request** at the bottom (side by side, 44 px tall on a phone), and the times in between **scroll inside their own box** with each day's name kept on top. Focus starts on the dialog (a screen reader reads the title and description first; no time looks pre-selected); Escape, Close or Cancel go back to `/requests` and put focus on the page title. "Not available" and "No free time slots" are shown inside the same dialog with Close (and Browse people). |
| Picking a time | Native radio buttons in a labelled `radiogroup` (Tab, arrow keys, Space), 44 px tall on a phone, a tick as well as a fill on the chosen time, "6 free times, shown in the event's time zone." under the label, and "Chosen time: Fri 11 Dec, 1:00–1:20 PM" next to the button (Send stays disabled until a time is picked). The message uses the shared `Field` ("Message (optional)", counter as its description). The same form (`SlotForm`) serves Propose new time, so both screens look and behave alike. |
| Accept, Decline, Cancel request, Cancel meeting | Shared `SubmitButton`: while one runs, the buttons are disabled and the one used shows a spinner with "Accepting…", "Declining…", "Cancelling…". `useSubmitLock()` (`src/components/requests/submit-lock.ts`) also refuses a second submit that arrives before React disables the button, so a double click sends one answer. Errors use `FormMessage`. |
| Agenda | Each meeting leads with **"9:15 AM · Table 4"** in large type (24 px on a phone, 30 px from 640 px), then "9:15–9:30 AM · 15 min" and "With <name>" (underlined link). Propose new time and Cancel are 44 px tall on a phone. |
| Times | Attendee screens of this module use a 12-hour clock in the event time zone: `formatClockTime()`, `formatTimeRange()` ("9:15–9:30 AM", "11:45 AM–12:15 PM"), `formatAtAGlance()` in `src/lib/domain/meeting-time.ts` (built from Intl parts, so no narrow no-break space). Organizer screens (NET-05, NET-08) keep `formatSlotLabel()`. |
| Wording and components | Result banners use `Notice` and take focus when they appear (`ResultNotice`), so the outcome of Accept, Send or Cancel is read out. Status filters use the shared `FilterNav`; Inbox, Sent and Cancelled are `Section`s; empty lists use `EmptyState` with a next step (Edit profile, Browse people, Show all requests); loading uses `PageSkeleton` and errors `RouteError`. The cancel dialog's way out is **Close** (it used "Keep meeting"; `UI.md` discourages "Keep", and "Cancel" next to "Cancel meeting" would be ambiguous) and its text says the cancel cannot be undone. |

### axe findings fixed
| Page | Rule (impact) | Fix |
|---|---|---|
| Agenda | `label-content-name-mismatch` (serious): "Propose new time" was named "Propose **a** new time for the meeting with …" | Accessible name "Propose new time for the meeting with …" |
| Sent | same rule: "Cancel request" was named "Cancel **the** request to …" | "Cancel request to …" |

After the fixes axe reports no critical or serious issue on the request dialog, the Inbox and Sent lists (also with a pending request on each side), the agenda and the cancel dialog, light and dark, at 375 px and 1440 px.

### Tests
- Unit: `src/lib/domain/meeting-time.test.ts`, `src/components/requests/submit-lock.test.ts`, `src/components/requests/polish.test.tsx` (scroll box and fill layout, 44 px targets, radiogroup, Send disabled until a time is picked, Cancel before Send, FilterNav, agenda headline), plus the 12-hour labels in the existing request and agenda tests.
- End to end: `e2e/meeting-requests-polish.spec.ts` on both projects (`mobile-375`, `desktop-1440`):
  - axe on the request dialog, Inbox and Sent, agenda and cancel dialog in light and dark, and on Inbox and Sent with a pending request;
  - at 375 × 667 the dialog is inside the screen, title, message and both buttons are visible, and the times scroll inside their box while the buttons stay put;
  - Accept and Decline: a double click posts the server action once (counted), the button shows "Accepting…" / "Declining…" and both are disabled while it runs, and focus moves to the result;
  - agenda headlines read "9:15 AM · Table 4", at least 24 px and semibold; buttons 44 px on a phone;
  - the dialog by keyboard: focus on open, Tab / Space / arrow keys, Escape returns focus to the page title.
  Each test cleans up (declines, or accepts and then cancels), so the seed's six free times on 11 Dec stay free.
- `e2e/meeting-requests.spec.ts` follows the dialog, reads 12-hour labels, and no longer fails on a second run (its banner check matched the dev server's "Rendering…" indicator too, and its last check expected exactly one cancelled meeting at that time).
- `e2e/ui-consistency.spec.ts` (attendee pages, light and dark, both widths) passes for `/requests` and `/agenda`.

### Running them
```
npm test
npm run test:e2e -- e2e/meeting-requests-polish.spec.ts e2e/meeting-requests.spec.ts   # local stack, seed times still ahead
```

## Stage 5: Stretch

Two optional extras once the module is complete: limits on meeting requests per attendee, set by the organizer, and organizers booking a meeting for two attendees. One migration, `supabase/migrations/20261211055443_meeting_request_limits_organizer_booking.sql`. Builds on `main` (stage 4 is merged).

### Screens
| Screen | Who | What |
|---|---|---|
| `/organize/meetings/limits` ("Request limits") | Owners and admins edit, staff read | Two optional whole numbers (1 to 100) per event: requests per attendee per day and pending requests at once. A blank box means no limit. Reached from the "Request limits" button on `/organize/meetings`. |
| `/organize/meetings/book` ("Book a meeting") | Any organizer role | Two attendees (listed from `attendee_directory`, up to 500 by name) and a slot that is not over, grouped by day. On success the message names both people, the time and the table. Reached from the "Book a meeting" button on `/organize/meetings`. |
| `/agenda` and the organizer meetings table | Attendees, organizers | A meeting an organizer booked shows **Booked by organizer**. |

Both new screens have `loading.tsx` and `error.tsx`, one `<h1>`, breadcrumbs back to Meetings, labelled controls and `FormMessage` answers.

### Request limits
- Table `networking.request_limits` (`event_id` primary key, `max_requests_per_day`, `max_pending_requests`, `updated_at`, `updated_by`). No row, or a null column, is no limit. RLS: event attendees and organizers (and platform admins, read-only) select; only owners and admins of the event's organization insert, update and delete. The server stamps `updated_at` and `updated_by`; every change writes an `audit_log` row (`request_limits.updated`, with the old and new values).
- A `BEFORE INSERT` trigger `meeting_requests_limits` enforces them for every way of creating a request (`request_meeting()` or a direct insert with RLS). It takes a per-sender advisory lock first, so two parallel requests cannot both pass the count.
  - **Per day** (`NW016`): requests the attendee sent that calendar day in the event's time zone, whatever their status (so withdrawing a request does not give the day back). Midnight is the event's midnight, not UTC.
  - **Pending** (`NW017`): the attendee's `pending` requests whose slot has not ended. Answering, declining or withdrawing frees a place.
  - Proposals for a new time (`reschedules_meeting_id`) are exempt and not counted: they belong to a meeting that already exists. Meetings booked by an organizer are not requests.
  - The daily limit is checked first, so an attendee who hit both limits is told about the daily one.
- The request dialog shows the message with the number ("You have reached the limit of 5 requests per day for this event. Try again tomorrow."): `sendRequest` reads the limits only after `NW016` or `NW017` and passes them to `requestErrorMessage(error, limits)`. When the limits cannot be read, the fixed texts from `src/lib/domain/errors.ts` are shown (they name the limit without the number).

### Organizer booking
`networking.organizer_book_meeting(p_attendee_a, p_attendee_b, p_slot) returns uuid` (SECURITY DEFINER, `search_path = ''`, granted to `authenticated` and `service_role`, not `anon`):
1. The caller must manage the slot's event (`can_manage_event`). An unknown slot and a slot of someone else's event both answer `NW003`. Platform admins are read-only and cannot book.
2. The two attendees must be different, **joined** and in that event (`NW003`), the event must be open (`NW006`), and neither may have blocked the other (`NW003`). Group rules are deliberately not applied: the organizer decides who should meet.
3. It takes the same per-slot advisory lock as `accept_meeting_request()`, so a booking and an accept in one slot run one at a time. `NW001` when either attendee already has a scheduled meeting in the slot or marked it unavailable.
4. It picks the table with the same rule as accepting a request (active, free in the slot, reserved for either attendee's group first, then `sort_order`, name) and retries on a table race; `NW002` when none is free. The unique indexes stay the final guard.
5. The meeting has `request_id = null`, `created_by` = the organizer and `booked_by_organizer = true` (new column; `meetings_guard()` now also stops attendees changing it). Either attendee's pending requests for that slot expire.
6. Both attendees get a `meeting.booked` outbox row (time, table, other person; nothing is sent) and an `audit_log` row `meeting.booked_by_organizer` records the organizer, both attendees, the slot and the table.

Like the rest of the module, the function does not look at the clock: the booking page only lists slots that are not over, but a direct call can book one that is (see "Known gap" in Stage 3, [#74](https://github.com/thinkbit/event-networking/issues/74)).

### Code
`src/lib/domain/request-limits.ts` (input rules, `limitMessage()`), `src/lib/domain/organizer-booking.ts` (input rules, messages, the "Booked by organizer" label), `src/lib/meetings/{limits,booking}.ts` (loaders), `src/app/(app)/organize/meetings/{limits,book}/` (page, actions, loading, error), `src/components/meetings/{request-limits-form,book-meeting-form}.tsx`. `loadMeetings()` marks organizer-booked rows with one extra read, because `event_meetings()` does not return that column.

### Tests
- `supabase/tests/request_limits.test.sql`: who reads and writes the limits (attendee, staff, other organization, platform admin, anon, owner), server-stamped columns, value checks, audit rows; per-day and pending limits through the function and through a direct insert, withdrawing and declining, the event-time-zone day boundary, a slot that has ended, proposals exempt, other attendees unaffected; organizer booking (staff may book, `booked_by_organizer`, both attendees see it, audit and outbox rows, same table rules, sponsor booth, no free table, busy attendee, availability block, blocked pair, group rules not applied, pending requests expire, closed event, who may not book, attendees cannot clear the mark or insert meetings, cancel frees the slot).
- `supabase/tests/concurrency.sh` cases 8 (two requests of one attendee at once with a daily limit of 1: one stored, one `NW016`) and 9 (an organizer booking and an accept for the same attendee at once: one meeting).
- Unit: `src/lib/domain/{request-limits,organizer-booking,errors}.test.ts`, `src/lib/meetings/{queries,stretch-loaders}.test.ts`, `src/app/(app)/organize/meetings/{limits,book}/actions.test.ts` and `pages.test.tsx`, `src/components/meetings/stretch.test.tsx`, and the limit messages in `src/app/(app)/requests/actions.test.ts`.
- End to end: `e2e/meeting-requests-stretch.spec.ts` on `mobile-375` and `desktop-1440`: axe on the limit settings (owner, with an error, and staff read-only) and on the booking form (also with errors); an attendee going over the pending limit sees the message naming it; an organizer books two attendees and both see "Booked by organizer". It cleans up after itself and, like the other meeting specs, needs the local stack and a seed slot that is still in the future.

### Accessibility
Both screens use the shared `Page`, `PageHeader`, `Section`, `Field`, `NativeSelect`, `SubmitButton` and `FormMessage`, so every control has a label, errors are linked with `aria-describedby` and announced, answers sit in a live region and focus is visible. axe (WCAG 2.x A and AA, best practice) was run on the rendered limit settings (owner and staff) and booking form at 375 px and 1440 px with the production CSS: no violations at all, no sideways scroll. The full-stack run is the e2e spec above.

### Running them
```
bash supabase/tests/run.sh          # SQL checks + concurrency (throwaway Postgres 16)
npm test                            # unit tests
npm run test:e2e -- e2e/meeting-requests-stretch.spec.ts   # needs the local Supabase stack (docs/modules/NET-02.md)
```
