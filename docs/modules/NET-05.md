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
