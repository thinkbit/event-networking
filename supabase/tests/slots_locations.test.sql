-- NET-05-1 Slots & locations (Core): meeting window rules, save_meeting_window() and locations.
-- Runs after rls_test.sql (which creates the tests.* helpers). Each block is rolled back.
--   event 1 = e...01 (Asia/Manila, Dec 10-11 2026, org 1), window 90...01 (Dec 10 09:00-12:00,
--   15 min, has requests and meetings), window 90...02 (Dec 11 13:00-15:00, 20 min, no bookings)

\set ON_ERROR_STOP 1
\set QUIET 1

-- ==========================================================================================
-- Seed: Dec 10 09:00-12:00 in 15-minute slots (Asia/Manila), with the 10:30-10:45 break
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner
select tests.ok(
  (select string_agg(to_char(s.starts_at at time zone 'Asia/Manila', 'HH24:MI') || '-' ||
                     to_char(s.ends_at at time zone 'Asia/Manila', 'HH24:MI'), ',' order by s.starts_at)
   from networking.slots s where s.window_id = '90000000-0000-4000-8000-000000000001')
  = '09:00-09:15,09:15-09:30,09:30-09:45,09:45-10:00,10:00-10:15,10:15-10:30,10:45-11:00,11:00-11:15,11:15-11:30,11:30-11:45,11:45-12:00',
  'seed window shows Dec 10 09:00-12:00 in 15-minute slots (Manila time)');
rollback;

-- ==========================================================================================
-- save_meeting_window: create, validate, overlap (NW008)
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '09:00', '10:00', 10) as new_window \gset
select tests.ok((select count(*) from networking.slots where window_id = :'new_window') = 6,
  'organizer adds a window and generate_slots creates its slots (6 x 10 min)');
select tests.ok((select start_at from networking.meeting_windows where id = :'new_window') = '2026-12-11 01:00:00+00',
  'window times are read in the event time zone (09:00 Manila = 01:00 UTC)');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '09:30', '10:30', 15)$$,
  'NW008', 'a window that overlaps another window is rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '14:00', '16:00', 30)$$,
  'NW008', 'a window that overlaps the seed window is rejected');
select tests.ok(networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '10:00', '11:00', 15) is not null,
  'a window that only touches another window is fine');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '17:00', '16:00', 15)$$,
  '23514', 'a window that ends before it starts is rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '17:00', '17:00', 15)$$,
  '23514', 'a window that ends when it starts is rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '17:00', '18:00', 5)$$,
  '23514', 'slot length below 10 minutes is rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '17:00', '19:00', 90)$$,
  '23514', 'slot length above 60 minutes is rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '17:00', '18:00', 25)$$,
  '23514', 'a slot length that does not divide the window is rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '17:00', '17:10', 15)$$,
  '23514', 'a window shorter than one slot is rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-12', '09:00', '10:00', 15)$$,
  '23514', 'a window outside the event dates is rejected');
rollback;

-- Direct inserts hit the same rules (the RPC is not the only guard).
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes)
  values ('e0000000-0000-4000-8000-000000000001', '2026-12-10', '2026-12-10 11:00+08', '2026-12-10 13:00+08', 15)$$,
  'NW008', 'a direct insert that overlaps another window raises NW008');
rollback;

-- ==========================================================================================
-- Editing windows: free windows can change, booked windows are locked (NW004)
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok(networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002',
  '2026-12-11', '13:00', '16:00', 30) = '90000000-0000-4000-8000-000000000002', 'organizer edits a window without bookings');
select tests.ok((select count(*) from networking.slots where window_id = '90000000-0000-4000-8000-000000000002') = 6,
  'editing regenerates the slots (13:00-16:00 in 30 min = 6)');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000001', '2026-12-10', '09:00', '12:00', 20)$$,
  'NW004', 'editing a window that already has meetings is blocked');
select tests.throws($$update networking.meeting_windows set end_at = '2026-12-10 12:30+08' where id = '90000000-0000-4000-8000-000000000001'$$,
  'NW004', 'a direct update of a booked window is blocked');
select tests.throws($$delete from networking.meeting_windows where id = '90000000-0000-4000-8000-000000000001'$$,
  'NW004', 'deleting a booked window is blocked');
delete from networking.meeting_windows where id = '90000000-0000-4000-8000-000000000002';
select tests.ok((select count(*) from networking.slots where window_id = '90000000-0000-4000-8000-000000000002') = 0,
  'deleting a window without bookings removes its slots');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002', '2026-12-11', '13:00', '14:00', 15)$$,
  'NW005', 'editing a missing window raises NW005');
rollback;

begin;
-- Deleting the whole event still cascades through a booked window.
delete from networking.events where id = 'e0000000-0000-4000-8000-000000000001';
select tests.ok((select count(*) from networking.meeting_windows where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  'deleting an event removes its windows even when they have meetings');
rollback;

-- ==========================================================================================
-- Who may save windows
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '17:00', '18:00', 15)$$,
  'NW003', 'attendees cannot add meeting windows');
select tests.ok((select count(*) from networking.meeting_windows where event_id = 'e0000000-0000-4000-8000-000000000001') = 2,
  'attendees can read their event''s windows');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '17:00', '18:00', 15)$$,
  'NW003', 'another org''s owner cannot add windows to this event');
select tests.throws($$select networking._window_has_bookings('90000000-0000-4000-8000-000000000001')$$,
  '42501', 'the internal bookings helper is not callable by clients');
select tests.login_anon();
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '17:00', '18:00', 15)$$,
  '42501', 'anon cannot call save_meeting_window');
rollback;

-- ==========================================================================================
-- Locations: organizers manage, attendees read, one meeting per location per slot
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
insert into networking.locations (event_id, name, sort_order) values ('e0000000-0000-4000-8000-000000000001', 'Room 101', 10);
select tests.ok((select count(*) from networking.locations where event_id = 'e0000000-0000-4000-8000-000000000001') = 6,
  'organizer adds a location');
select tests.throws($$insert into networking.locations (event_id, name) values ('e0000000-0000-4000-8000-000000000001', 'room 101')$$,
  '23505', 'location names are unique per event (case-insensitive)');
select tests.throws($$insert into networking.locations (event_id, name) values ('e0000000-0000-4000-8000-000000000001', '   ')$$,
  '23514', 'a location needs a name');
select tests.throws($$delete from networking.locations where id = '91000000-0000-4000-8000-000000000001'$$,
  '23503', 'a location that hosted meetings cannot be deleted (deactivate it instead)');
select tests.throws($$insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
  select m.event_id, m.slot_id, m.location_id, 'c0000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-000000000010'
  from networking.meetings m where m.status = 'scheduled' limit 1$$,
  '23505', 'a location hosts only one meeting per slot');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee
select tests.ok((select count(*) from networking.locations where event_id = 'e0000000-0000-4000-8000-000000000001') = 6,
  'attendees can read their event''s locations');
select tests.throws($$insert into networking.locations (event_id, name) values ('e0000000-0000-4000-8000-000000000001', 'Sneaky Table')$$,
  '42501', 'attendees cannot add locations');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.ok((select count(*) from networking.locations where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  'another org cannot see this event''s locations');
rollback;
