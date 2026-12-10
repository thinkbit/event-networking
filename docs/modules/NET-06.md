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
