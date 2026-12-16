# Slots & locations (NET-05)

Migration `20261209083142_slots_locations_core.sql` adds the organizer rules for meeting windows; the screen is `/organize/schedule`.

- **Slot length 10–60 minutes that fits the window evenly** (`meeting_windows_slot_minutes_core`, `meeting_windows_slot_fits`; 23514). The original 5–240 check stays but the new one is stricter.
- **Windows of one event never overlap**: trigger `meeting_windows_no_overlap` raises **NW008**; exclusion constraint `meeting_windows_no_overlap` backs it for concurrent inserts (23P01). Touching windows (12:00 end, 12:00 start) are fine.
- **A window with meetings or meeting requests is locked**: trigger `meeting_windows_guard_bookings` rejects updates of its times and deletes with **NW004** (deleting the whole event still cascades). Map with `windowErrorMessage()` from `@/lib/domain/schedule`.
- **`save_meeting_window(p_event_id, p_window_id, p_day, p_start_time, p_end_time, p_slot_minutes)`** (organizers; SECURITY DEFINER): creates (`p_window_id` null) or updates a window from the local day and `HH:mm` times in the event's `time_zone`, then calls `generate_slots()`, in one transaction. Returns the window id. Errors NW003, NW004, NW005, NW008, 23514.
- Locations use the existing `locations` table: name unique per event (case-insensitive), deactivate instead of delete once a location hosted meetings (23503). One meeting per location per slot is the existing `meetings_location_slot_key` index.
- Domain helpers (`src/lib/domain/schedule.ts`): `checkWindowTimes`, `previewWindowSlots`, `findOverlappingWindow`, `isWindowLocked`, `eventDays`, zod inputs `meetingWindowInput` / `createLocationInput`, `windowErrorMessage` / `locationErrorMessage`. SQL checks: `supabase/tests/slots_locations.test.sql`.

## Attendee availability (NET-05-2)

Screen **`/availability`** (attendees, current event): a day view of every meeting slot of the event, one day at a time (day links on top when the event has several days; `?day=YYYY-MM-DD`, default today in the event's time zone, else the first day). Each slot shows its time and its state in words and by icon, never by colour alone:

- **Open**: others can request it. Button **Block** ("I cannot meet then").
- **Blocked**: the attendee marked it unavailable. Button **Make available**.
- **Meeting**: the attendee has a scheduled meeting then. No button; the row says to cancel the meeting in the agenda first (link to `/agenda`).
- Slots that have started show **Over** and cannot be changed (the server action refuses them too).

The day summary counts open, blocked and meeting slots. States come from the attendee's own `availability_blocks` rows and `attendee_busy_slots(me)` (a busy slot that is not blocked is a meeting). Empty states: no event joined, no meeting times set yet; `loading.tsx` and `error.tsx` cover loading and failures.

Server action `setSlotAvailability` (`src/app/(app)/availability/actions.ts`): posts only the slot id and the wanted state (zod `availabilityInput`); the event comes from the slot and the attendee from the session; inserts or deletes the caller's own row (RLS). A duplicate block (23505) counts as done. Errors through `availabilityErrorMessage()`.

Database (migration `20261214055451_availability_complete.sql`, no new table):

- **`availability_blocks_guard`** (BEFORE INSERT on `availability_blocks`): takes the same per-slot lock as `accept_meeting_request()` / `organizer_book_meeting()`; raises **NW020** when the attendee has a scheduled meeting in the slot ("cancel the meeting first"); expires the attendee's pending requests (sent and received) for that slot, since they could never be accepted.
- **`meeting_requests_slot_not_blocked`** (BEFORE INSERT on `meeting_requests`): a request or a proposal for a new time in a slot the recipient blocked raises **NW001**, the same answer as "has a meeting", so the sender never learns why.
- Privacy is unchanged: others cannot read `availability_blocks` (own rows, organizers, platform admins only); they only get slot ids from `attendee_busy_slots()`.

Domain helpers (`src/lib/domain/availability.ts`): `slotAvailability`, `buildAvailabilityDays`, `pickAvailabilityDay`, `canToggleSlot`, `availabilityInput`, `availabilityErrorMessage`. SQL checks: `supabase/tests/availability.test.sql`. Two existing checks in `meeting_requests.test.sql` and `meeting_requests_security.test.sql` that requested a blocked slot now expect NW001 at request time.

## Test and security (NET-05-3)

What is tested, and the fixes this stage made (migration `20261215023129_slots_locations_security.sql`). Every fix has a test that fails without it.

**Fixes**

- **Slot generation is capped.** A crafted request could insert one meeting window spanning months (only its start day was checked) and call `generate_slots()`: 30 days of 10-minute slots made 4,320 rows, a year about 52,000. Now a window holds at most **500 slots** (constraint `meeting_windows_max_slots`) and **20 breaks** (`meeting_windows_breaks_max`), and `generate_slots()` refuses a window above either limit before it writes anything (23514; also for rows saved before the constraints, which are `NOT VALID` so the migration never fails on old data). The mirror `generateSlots()` throws a `RangeError` for the same limits (`MAX_SLOTS_PER_WINDOW`, `MAX_BREAKS_PER_WINDOW` in `src/lib/domain/slots.ts`). Windows saved from the screen stay within one day (at most 143 slots).
- **Slots come only from `generate_slots()`.** Organizers could insert or move slots directly through the API, which skipped the cap and the window's bounds. `slots_insert` / `slots_update` are now the deny policies `slots_insert_none` / `slots_update_none`. `generate_slots()`, `save_meeting_window()` and `duplicate_event()` are unaffected; deleting a free slot is still allowed.
- **A forged availability block no longer reveals meetings.** `availability_blocks_guard()` runs before RLS and answered **NW020** for any attendee id, so blocking a slot "for" someone else told you whether they had a meeting then (and, with `attendee_busy_slots()`, a meeting apart from a block), even for hidden people or another event. New trigger `availability_blocks_caller_check` (SECURITY INVOKER, fires first) refuses a row that is not the caller's own with the same 42501 as RLS.
- **A forged meeting request no longer reveals blocked slots.** `meeting_requests_slot_not_blocked()` answered **NW001** to a request in someone else's name (or to someone the sender may not request) exactly when the recipient had blocked the slot. New trigger `meeting_requests_sender_check` fires just before it and refuses such a request with 42501. The real sender still gets NW001, through the API, `request_meeting()` and `propose_new_time()`.
- **The window form checks the day is a real date.** `meetingWindowInput` accepted `2026-02-30`, which the database refused with a raw error (shown as "Something went wrong"); now it answers "Pick a day." before the database is called.

**Tests**

- Unit: `src/lib/domain/slot-generation.test.ts`: several windows over the event's days (no overlaps, each slot inside its window and on its local day, early-morning times on the previous UTC day), a DST change, slot lengths that do not divide the window (the tail is dropped, the organizer form and the database refuse such windows), the 500-slot and 20-break caps, and that the TypeScript limits match the migration.
- Actions: `src/app/(app)/organize/schedule/actions.test.ts`: every window and location action checks the organizer role before anything else, validates with zod before the database is called, sends only the parsed fields, answers "not allowed" when RLS hides the row, and never shows a raw database message. `src/app/(app)/availability/actions.test.ts` also checks that an attendee in two events blocks with the attendee row of the slot's own event.
- Database: `supabase/tests/slots_locations_security.test.sql` (105 checks): attendees (also removed or not yet joined ones), other organizations, the platform admin and `anon` cannot create, change or delete windows, slots or locations; overlapping windows raise **NW008** (same times, inside, around, either edge, moving a window, through `save_meeting_window`), touching windows and other events are fine, and the exclusion constraint backs the trigger (23P01); the caps; `attendee_busy_slots()` gives busy slot ids (so busy times) but no partner, location or reason, and nothing for hidden people, people who blocked you or other organizations; nobody blocks a slot for another attendee or in another event (42501 / 23503), blocks cannot be moved or handed over; the fixes above.
- End-to-end: `e2e/availability.spec.ts`: an attendee blocks a slot on `/availability`, sees it as Blocked in the day view (also after a reload) and makes it available again, at 375 px and 1440 px. It moves the seed event to start tomorrow first when its dates are over (`e2e/support/shift-seed-dates.sql`, like the journeys; `E2E_SKIP_SEED_SHIFT=1` skips it).

**Security check of this module's code**

- Every server action calls `requireOrganizer()` / `requireUser()` first and validates its input with zod (`meetingWindowInput`, `createLocationInput`, `renameLocationInput`, `locationActiveInput`, `windowIdInput`, `locationIdInput`, `availabilityInput`). The event-level check is the database's: `save_meeting_window()` and `generate_slots()` check `can_manage_event`, the tables use RLS. The availability action posts only the slot id and the wanted state; the event comes from the slot and the attendee row from the session.
- Errors go through `windowErrorMessage()`, `locationErrorMessage()` and `availabilityErrorMessage()`: fixed messages, never the database's text.
- The module has no route handlers. Pages read through RLS only (`src/lib/schedule/data.ts`, `src/lib/meetings/availability.ts`); the organizer screen only offers events of the user's own organizations.
- Found outside this module: `meeting_requests_limits()` (NET-06) leaks a forged sender's request counts the same way; reported as [#97](https://github.com/thinkbit/event-networking/issues/97).

## Polish (NET-05-4)

UX and accessibility pass over `/organize/schedule` (meeting windows and locations) and `/availability`, at 375 px and 1440 px. No database change.

**What changed**

- **Make available had a serious axe issue.** Its accessible name ("Make Thu 17 Dec, 9:15–9:30 AM available again") split the visible text, so voice-control users could not say "Make available" (axe `label-content-name-mismatch`, WCAG 2.5.3). Names now start with the visible text: "Make available: Thu 17 Dec, 9:15–9:30 AM", "Block Thu 17 Dec, 9:15–9:30 AM: I cannot meet then" (`slotToggleText()` in `src/lib/domain/availability.ts`). The first axe run missed it because the seed has no blocked slot; the new test blocks one first.
- **Blocking by keyboard kept dropping the focus.** The button was `disabled` while the action ran, which sends the focus to the top of the page. It is now `aria-disabled` (the submit lock still stops a second post), so the same button keeps the focus and reads "Make available" afterwards.
- **Focus in the schedule editor.** Add window and Edit move the focus to the form's Day field; Save, Cancel and Escape give it back to the button that opened the form; after deleting a window it goes to Add window. Rename moves the focus to the name field and Save, Cancel or Escape give it back to Rename; after adding a location the focus is back in the name field; after deleting one it goes there too. Activate / Deactivate keep the focus while they run.
- **Clearer names and states.** Activate / Deactivate say which location they change ("Deactivate Table 1"; four plain "Deactivate" buttons could not be told apart). Each location shows **Active** or **Inactive** with an icon. Booked slots in "Show slots" have a lock icon (was a coloured dot) and the summary says how many are booked. The rename field is labelled "New name for Table 1", the slot field "Slot length (minutes)".
- **Window form errors point at their fields.** The message is linked (`aria-describedby`) to the fields it is about and only those are `aria-invalid`: End for "must end after it starts", Start and End for an overlap, Slot length for a length that is out of range or does not fit.
- Already fine and now tested: open, blocked and meeting slots differ by a word and an icon; at 375 px the day view is a vertical list (it stays a list at 1440 px, in the narrow page column); every field has a visible label; no page scrolls sideways.

**Tests**

- `e2e/slots-locations-accessibility.spec.ts` (12 tests over the two viewports): axe (no critical or serious issues) on the schedule editor, the window form (also with an error), the locations list while renaming and with the delete dialog open, and the day view with open, blocked and meeting slots; visible labels on every window and location field; distinct Activate / Deactivate names; the vertical list at 375 px; block and unblock by keyboard with the focus kept; the focus moves of the window and location forms (add, edit, cancel, Escape, delete). Each test undoes what it changes. Without the fixes, five of the six tests fail; the sixth (words and icons, vertical list) passed before and guards it.
- Unit: `slotToggleText()` in `src/lib/domain/availability.test.ts`; `src/components/availability/availability.test.tsx` (toggle buttons never `disabled`, name starts with the visible text); `src/components/schedule/schedule.test.tsx` (location names on the toggles, Active / Inactive with icons, the label of the new location field, booked slots with a lock, ids for focus return).
- `e2e/availability.spec.ts` and the organizer journey (`e2e/organizer-setup.spec.ts`) use the new button and field names.
