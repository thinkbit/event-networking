-- NET-05-5 Slots & locations (Stretch): breaks inside a window and locations reserved for a group.
-- Runs after rls_test.sql (which creates the tests.* helpers). Each block is rolled back.
--   event 1 = e...01 (Asia/Manila, Dec 10-11 2026, org 1). Window 90...01 (Dec 10 09:00-12:00,
--   15 min, break 10:30-10:45, has meetings), window 90...02 (Dec 11 13:00-15:00, 20 min, free).
--   Groups: f...01 Buyer, f...02 Seller, f...03 Sponsor. Locations: Table 1-4 (91...01-04, sort 1-4),
--   Sponsor Booth A (91...05, sort 5, reserved for Sponsor).
--   Attendees: 01, 03, 06 buyers; 02, 04 sellers; 05, 10 sponsors (user b...0(10+n)).

\set ON_ERROR_STOP 1
\set QUIET 1

-- ==========================================================================================
-- Breaks: save_meeting_window(..., p_breaks) skips them when generating slots
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '09:00', '12:00', 15,
  '[{"start": "10:30", "end": "10:45"}]') as w \gset
select tests.ok(
  (select string_agg(to_char(s.starts_at at time zone 'Asia/Manila', 'HH24:MI'), ',' order by s.starts_at)
   from networking.slots s where s.window_id = :'w')
  = '09:00,09:15,09:30,09:45,10:00,10:15,10:45,11:00,11:15,11:30,11:45',
  'a 10:30-10:45 break: 11 slots and none between 10:30 and 10:45');
select tests.ok(
  (select breaks from networking.meeting_windows where id = :'w')
  = jsonb_build_array(jsonb_build_object('start_at', timestamptz '2026-12-11 10:30+08', 'end_at', timestamptz '2026-12-11 10:45+08')),
  'the break is stored as instants in the event time zone');
select tests.ok(not exists (
  select 1 from networking.slots s where s.window_id = :'w'
    and s.starts_at < '2026-12-11 10:45+08' and s.ends_at > '2026-12-11 10:30+08'),
  'no slot overlaps the break');

-- Two breaks, one of them touching the window end.
select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', :'w', '2026-12-11', '09:00', '12:00', 15,
  '[{"start": "10:00", "end": "10:30"}, {"start": "11:30", "end": "12:00"}]') as w2 \gset
select tests.ok((select count(*) from networking.slots where window_id = :'w') = 8,
  'two breaks (10:00-10:30, 11:30-12:00): 12 - 4 = 8 slots');

-- Touching breaks are fine.
select tests.ok(networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', :'w', '2026-12-11', '09:00', '12:00', 15,
  '[{"start": "10:00", "end": "10:15"}, {"start": "10:15", "end": "10:30"}]') = :'w',
  'two breaks that only touch are accepted');
select tests.ok((select count(*) from networking.slots where window_id = :'w') = 10, 'touching breaks: 10 slots');

-- p_breaks null keeps the breaks; an empty list removes them.
select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', :'w', '2026-12-11', '09:00', '12:00', 15) as kept \gset
select tests.ok(jsonb_array_length((select breaks from networking.meeting_windows where id = :'w')) = 2,
  'saving without breaks (six arguments) keeps the window''s breaks');
select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', :'w', '2026-12-11', '09:00', '12:00', 15, '[]') as cleared \gset
select tests.ok((select breaks from networking.meeting_windows where id = :'w') = '[]'::jsonb
  and (select count(*) from networking.slots where window_id = :'w') = 12,
  'an empty list removes the breaks and the slots come back');
rollback;

-- Break that does not divide into slots: the next slot starts at the break's end, a short tail is dropped.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner
select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '09:00', '10:00', 15,
  '[{"start": "09:15", "end": "09:25"}]') as w \gset
select tests.ok(
  (select string_agg(to_char(s.starts_at at time zone 'Asia/Manila', 'HH24:MI'), ',' order by s.starts_at)
   from networking.slots s where s.window_id = :'w') = '09:00,09:25,09:40',
  'after a 10-minute break slots restart at its end; the 5-minute tail is dropped (mirror of generateSlots)');
rollback;

-- ==========================================================================================
-- Breaks: validation (23514)
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '09:00', '12:00', 15, '[{"start": "08:45", "end": "09:15"}]')$$,
  '23514', 'a break that starts before the window is rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '09:00', '12:00', 15, '[{"start": "11:45", "end": "12:15"}]')$$,
  '23514', 'a break that ends after the window is rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '09:00', '12:00', 15, '[{"start": "10:45", "end": "10:30"}]')$$,
  '23514', 'a break that ends before it starts is rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '09:00', '12:00', 15, '[{"start": "10:30", "end": "10:30"}]')$$,
  '23514', 'an empty break is rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '09:00', '12:00', 15, '[{"start": "10:30"}]')$$,
  '23514', 'a break without an end is rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '09:00', '12:00', 15, '[{"start": "25:00", "end": "26:00"}]')$$,
  '23514', 'a break with an invalid time is rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '09:00', '12:00', 15, '{"start": "10:30", "end": "10:45"}')$$,
  '23514', 'breaks that are not a list are rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '09:00', '12:00', 15, '[{"start": "10:00", "end": "10:30"}, {"start": "10:15", "end": "10:45"}]')$$,
  '23514', 'overlapping breaks are rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '09:00', '12:00', 15, '[{"start": "09:00", "end": "12:00"}]')$$,
  '23514', 'breaks that leave no slot are rejected');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '09:00', '12:00', 15,
  (select jsonb_agg(jsonb_build_object('start', to_char(time '09:00' + make_interval(mins => i * 5), 'HH24:MI'),
                                       'end', to_char(time '09:00' + make_interval(mins => i * 5 + 1), 'HH24:MI')))
   from generate_series(0, 20) i))$$,
  '23514', 'more than 20 breaks are rejected');
select tests.ok(not exists (select 1 from networking.meeting_windows w where w.event_id = 'e0000000-0000-4000-8000-000000000001' and w.day = '2026-12-11' and w.start_at = '2026-12-11 09:00+08'),
  'a refused window is not saved');
-- Direct writes hit the overlap rule too.
select tests.throws($$update networking.meeting_windows set breaks =
  '[{"start_at": "2026-12-11T13:20:00+08:00", "end_at": "2026-12-11T14:00:00+08:00"},
    {"start_at": "2026-12-11T13:40:00+08:00", "end_at": "2026-12-11T14:20:00+08:00"}]'
  where id = '90000000-0000-4000-8000-000000000002'$$,
  '23514', 'a direct update with overlapping breaks is rejected');
rollback;

-- ==========================================================================================
-- Breaks: locked windows and who may set them
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000001', '2026-12-10', '09:00', '12:00', 15, '[{"start": "11:00", "end": "11:15"}]')$$,
  'NW004', 'the breaks of a window with meetings cannot change');
select tests.throws($$update networking.meeting_windows set breaks = '[]' where id = '90000000-0000-4000-8000-000000000001'$$,
  'NW004', 'a direct update of a booked window''s breaks is blocked');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002', '2026-12-11', '13:00', '15:00', 20, '[{"start": "14:00", "end": "14:20"}]')$$,
  'NW003', 'an attendee cannot add breaks');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002', '2026-12-11', '13:00', '15:00', 20, '[{"start": "14:00", "end": "14:20"}]')$$,
  'NW003', 'another organization cannot add breaks');
select tests.login_anon();
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002', '2026-12-11', '13:00', '15:00', 20, '[]')$$,
  '42501', 'anon cannot call save_meeting_window');
rollback;

-- ==========================================================================================
-- Reserved locations: who can reserve
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
update networking.locations set reserved_group_id = 'f0000000-0000-4000-8000-000000000001'
where id = '91000000-0000-4000-8000-000000000002';
select tests.ok((select reserved_group_id from networking.locations where id = '91000000-0000-4000-8000-000000000002')
  = 'f0000000-0000-4000-8000-000000000001', 'an organizer reserves Table 2 for the Buyer group');
select tests.throws($$update networking.locations set reserved_group_id = 'f0000000-0000-4000-8000-000000000021'
  where id = '91000000-0000-4000-8000-000000000003'$$,
  '23503', 'a group of another event cannot be used');
update networking.locations set reserved_group_id = null where id = '91000000-0000-4000-8000-000000000005';
select tests.ok((select reserved_group_id from networking.locations where id = '91000000-0000-4000-8000-000000000005') is null,
  'an organizer removes a reservation');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000015'); -- attendee 05 (sponsor)
update networking.locations set reserved_group_id = 'f0000000-0000-4000-8000-000000000003'
where id = '91000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
update networking.locations set reserved_group_id = null where id = '91000000-0000-4000-8000-000000000005';
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin (read-only)
update networking.locations set reserved_group_id = null where id = '91000000-0000-4000-8000-000000000005';
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select reserved_group_id from networking.locations where id = '91000000-0000-4000-8000-000000000001') is null
  and (select reserved_group_id from networking.locations where id = '91000000-0000-4000-8000-000000000005') = 'f0000000-0000-4000-8000-000000000003',
  'attendees, other organizations and the platform admin cannot change reservations');
rollback;

-- ==========================================================================================
-- Reserved locations: meetings with the group use them first
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select l.name from networking.meetings m join networking.locations l on l.id = m.location_id
  where m.request_id = '92000000-0000-4000-8000-000000000003') = 'Sponsor Booth A',
  'a sponsor-buyer meeting gets the sponsor booth before Tables 1-4 (lower sort order)');
select tests.ok((select l.name from networking.meetings m join networking.locations l on l.id = m.location_id
  where m.request_id = '92000000-0000-4000-8000-000000000001') = 'Table 1',
  'a buyer-seller meeting never gets the sponsor booth');
rollback;

-- The booth is taken: the next sponsor meeting in that slot falls back to an unreserved table.
begin;
select tests.login('b0000000-0000-4000-8000-000000000020'); -- attendee 10 (sponsor)
insert into networking.meeting_requests (id, event_id, from_attendee_id, to_attendee_id, slot_id)
select '92000000-0000-4000-8000-000000000091', 'e0000000-0000-4000-8000-000000000001',
  'c0000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000003', s.id
from networking.slots s where s.event_id = 'e0000000-0000-4000-8000-000000000001' and s.starts_at = '2026-12-10 09:30+08';
select tests.login('b0000000-0000-4000-8000-000000000013'); -- attendee 03 accepts
select networking.accept_meeting_request('92000000-0000-4000-8000-000000000091') as m \gset
select tests.ok((select l.name from networking.meetings m join networking.locations l on l.id = m.location_id where m.id = :'m') = 'Table 1',
  'with the booth busy, a sponsor meeting gets the first free table');
rollback;

-- Only unreserved tables are free for a buyer-seller meeting: none left -> NW002, the booth stays free.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
update networking.locations set active = false where reserved_group_id is null;
select tests.login('b0000000-0000-4000-8000-000000000014'); -- attendee 04 accepts 03's request (09:15)
select tests.throws($$select networking.accept_meeting_request('92000000-0000-4000-8000-000000000002')$$,
  'NW002', 'a meeting without a sponsor never gets the sponsor booth (no free location)');
rollback;

-- A location reserved for the Buyer group is preferred for a buyer-seller meeting.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
update networking.locations set reserved_group_id = 'f0000000-0000-4000-8000-000000000001'
where id = '91000000-0000-4000-8000-000000000003';
select tests.login('b0000000-0000-4000-8000-000000000014');
select networking.accept_meeting_request('92000000-0000-4000-8000-000000000002') as m \gset
select tests.ok((select l.name from networking.meetings m join networking.locations l on l.id = m.location_id where m.id = :'m') = 'Table 3',
  'a buyer-seller meeting takes Table 3 (reserved for buyers) before Table 1');
rollback;

-- Organizer bookings follow the same order.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000006',
  (select s.id from networking.slots s where s.event_id = 'e0000000-0000-4000-8000-000000000001' and s.starts_at = '2026-12-10 11:00+08')) as m \gset
select tests.ok((select l.name from networking.meetings m join networking.locations l on l.id = m.location_id where m.id = :'m') = 'Sponsor Booth A',
  'an organizer booking with a sponsor gets the sponsor booth first');
select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004',
  (select s.id from networking.slots s where s.event_id = 'e0000000-0000-4000-8000-000000000001' and s.starts_at = '2026-12-10 11:00+08')) as m2 \gset
select tests.ok((select l.name from networking.meetings m join networking.locations l on l.id = m.location_id where m.id = :'m2') = 'Table 1',
  'an organizer booking without a sponsor gets an unreserved table');
rollback;
