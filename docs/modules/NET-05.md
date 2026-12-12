# Slots & locations (NET-05)

Migration `20261209083142_slots_locations_core.sql` adds the organizer rules for meeting windows; the screen is `/organize/schedule`.

- **Slot length 10–60 minutes that fits the window evenly** (`meeting_windows_slot_minutes_core`, `meeting_windows_slot_fits`; 23514). The original 5–240 check stays but the new one is stricter.
- **Windows of one event never overlap**: trigger `meeting_windows_no_overlap` raises **NW008**; exclusion constraint `meeting_windows_no_overlap` backs it for concurrent inserts (23P01). Touching windows (12:00 end, 12:00 start) are fine.
- **A window with meetings or meeting requests is locked**: trigger `meeting_windows_guard_bookings` rejects updates of its times and deletes with **NW004** (deleting the whole event still cascades). Map with `windowErrorMessage()` from `@/lib/domain/schedule`.
- **`save_meeting_window(p_event_id, p_window_id, p_day, p_start_time, p_end_time, p_slot_minutes)`** (organizers; SECURITY DEFINER): creates (`p_window_id` null) or updates a window from the local day and `HH:mm` times in the event's `time_zone`, then calls `generate_slots()`, in one transaction. Returns the window id. Errors NW003, NW004, NW005, NW008, 23514.
- Locations use the existing `locations` table: name unique per event (case-insensitive), deactivate instead of delete once a location hosted meetings (23503). One meeting per location per slot is the existing `meetings_location_slot_key` index.
- Domain helpers (`src/lib/domain/schedule.ts`): `checkWindowTimes`, `previewWindowSlots`, `findOverlappingWindow`, `isWindowLocked`, `eventDays`, zod inputs `meetingWindowInput` / `createLocationInput`, `windowErrorMessage` / `locationErrorMessage`. SQL checks: `supabase/tests/slots_locations.test.sql`.
