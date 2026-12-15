-- NET-05-3 Slots & locations (Test): who can write windows, slots, locations and availability
-- blocks; overlapping windows (NW008); the 500-slot cap; what attendee_busy_slots() reveals; and
-- the fixes of migration 20261215023129_slots_locations_security.sql (marked "fix" below: each of
-- those checks fails on the database before that migration).
-- Runs after rls_test.sql (which creates the tests.* helpers). Each block is rolled back.
--
-- Seed (supabase/seed.sql): event 1 = e...01 (open, Asia/Manila, Dec 10-11 2026, org 1: owner b...01,
-- staff b...02), event 2 = e...02 (draft, org 2: owner b...03), platform admin b...04.
-- Users b...(10+NN) = Sample Attendee NN (c...NN, event 1). 01 and 02 meet at 09:00 (Dec 10),
-- 05 and 01 at 09:30; 04 blocked 09:00; 09 is hidden; 06 blocked 05.
-- Window 90...01 = Dec 10 09:00-12:00 (15 min, booked), window 90...02 = Dec 11 13:00-15:00 (20 min, free).

\set ON_ERROR_STOP 1
\set QUIET 1

\set ev1 'e0000000-0000-4000-8000-000000000001'
\set ev2 'e0000000-0000-4000-8000-000000000002'
\set w_booked '90000000-0000-4000-8000-000000000001'
\set w_free '90000000-0000-4000-8000-000000000002'
\set table1 '91000000-0000-4000-8000-000000000001'
\set table2 '91000000-0000-4000-8000-000000000002'

select s.id as slot_0900 from networking.slots s where s.starts_at = '2026-12-10 09:00+08' \gset
select s.id as slot_1100 from networking.slots s where s.starts_at = '2026-12-10 11:00+08' \gset
select s.id as slot_1115 from networking.slots s where s.starts_at = '2026-12-10 11:15+08' \gset
select s.id as slot_1300 from networking.slots s where s.starts_at = '2026-12-11 13:00+08' \gset
select m.id as m_0102 from networking.meetings m where m.slot_id = :'slot_0900' and m.status = 'scheduled' \gset

-- ==========================================================================================
-- 1. Attendees cannot create or edit windows, slots or locations
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01

-- Windows
select tests.throws($$insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes)
  values ('e0000000-0000-4000-8000-000000000001', '2026-12-11', '2026-12-11 16:00+08', '2026-12-11 17:00+08', 15)$$,
  '42501', 'an attendee cannot insert a meeting window');
with u as (update networking.meeting_windows set end_at = '2026-12-11 16:00+08' where id = :'w_free' returning 1)
select tests.ok((select count(*) from u) = 0, 'an attendee cannot change a meeting window''s times');
with u as (update networking.meeting_windows set slot_minutes = 30 where event_id = :'ev1' returning 1)
select tests.ok((select count(*) from u) = 0, 'an attendee cannot change the slot length of any window');
with d as (delete from networking.meeting_windows where event_id = :'ev1' returning 1)
select tests.ok((select count(*) from d) = 0, 'an attendee cannot delete meeting windows');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '16:00', '17:00', 15)$$,
  'NW003', 'an attendee cannot add a window through save_meeting_window');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002', '2026-12-11', '13:00', '16:00', 30)$$,
  'NW003', 'an attendee cannot edit a window through save_meeting_window');
select tests.throws($$select networking.generate_slots('90000000-0000-4000-8000-000000000002')$$,
  'NW003', 'an attendee cannot regenerate a window''s slots');

-- Slots
select tests.throws($$insert into networking.slots (event_id, window_id, starts_at, ends_at)
  values ('e0000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002', '2026-12-11 16:00+08', '2026-12-11 16:20+08')$$,
  '42501', 'an attendee cannot insert a slot');
with u as (update networking.slots set starts_at = starts_at - interval '5 minutes' where window_id = :'w_free' returning 1)
select tests.ok((select count(*) from u) = 0, 'an attendee cannot move slots');
with d as (delete from networking.slots where event_id = :'ev1' returning 1)
select tests.ok((select count(*) from d) = 0, 'an attendee cannot delete slots');

-- Locations
select tests.throws($$insert into networking.locations (event_id, name) values ('e0000000-0000-4000-8000-000000000001', 'Sample Private Table')$$,
  '42501', 'an attendee cannot add a location');
with u as (update networking.locations set name = 'Renamed Table' where id = :'table1' returning 1)
select tests.ok((select count(*) from u) = 0, 'an attendee cannot rename a location');
with u as (update networking.locations set active = false where event_id = :'ev1' returning 1)
select tests.ok((select count(*) from u) = 0, 'an attendee cannot deactivate locations');
with u as (update networking.locations set reserved_group_id = 'f0000000-0000-4000-8000-000000000001' where id = :'table2' returning 1)
select tests.ok((select count(*) from u) = 0, 'an attendee cannot reserve a location for their group');
with d as (delete from networking.locations where id = :'table2' returning 1)
select tests.ok((select count(*) from d) = 0, 'an attendee cannot delete a location');

-- Nothing changed, and the attendee still reads their event's schedule.
select tests.ok((select count(*) from networking.meeting_windows where event_id = :'ev1') = 2
  and (select slot_minutes from networking.meeting_windows where id = :'w_free') = 20
  and (select end_at from networking.meeting_windows where id = :'w_free') = '2026-12-11 15:00+08',
  'the windows are unchanged and readable by the attendee');
select tests.ok((select count(*) from networking.slots where event_id = :'ev1') = 17
  and (select starts_at from networking.slots where id = :'slot_1300') = '2026-12-11 13:00+08',
  'the slots are unchanged and readable by the attendee');
select tests.ok((select count(*) from networking.locations where event_id = :'ev1' and active) = 5
  and (select name from networking.locations where id = :'table1') = 'Table 1',
  'the locations are unchanged and readable by the attendee');
rollback;

-- An invited attendee who has not joined, or one who was removed, cannot read the schedule either.
begin;
update networking.attendees set status = 'removed' where id = 'c0000000-0000-4000-8000-000000000007';
select tests.login('b0000000-0000-4000-8000-000000000017'); -- attendee 07, removed
select tests.ok((select count(*) from networking.meeting_windows) = 0
  and (select count(*) from networking.slots) = 0
  and (select count(*) from networking.locations) = 0,
  'a removed attendee reads no windows, slots or locations');
select tests.throws($$insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000007', '$$ || :'slot_1100' || $$')$$,
  '42501', 'a removed attendee cannot block slots with their old attendee row');
select tests.login('b0000000-0000-4000-8000-000000000021'); -- attendee 11, invited (not joined)
select tests.ok((select count(*) from networking.slots) = 0, 'an invited attendee who has not joined reads no slots');
rollback;

-- Other organizations, the platform admin and anon cannot change this event's schedule.
begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.throws($$insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes)
  values ('e0000000-0000-4000-8000-000000000001', '2026-12-11', '2026-12-11 16:00+08', '2026-12-11 17:00+08', 15)$$,
  '42501', 'another org''s owner cannot insert a window into this event');
select tests.throws($$select networking.generate_slots('90000000-0000-4000-8000-000000000002')$$,
  'NW003', 'another org''s owner cannot regenerate this event''s slots');
with u as (update networking.locations set active = false where event_id = :'ev1' returning 1)
select tests.ok((select count(*) from u) = 0, 'another org''s owner cannot deactivate this event''s locations');
select tests.throws($$insert into networking.locations (event_id, name) values ('e0000000-0000-4000-8000-000000000001', 'Sample Foreign Table')$$,
  '42501', 'another org''s owner cannot add a location to this event');

select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin: read-only
select tests.ok((select count(*) from networking.meeting_windows where event_id = :'ev1') = 2
  and (select count(*) from networking.locations where event_id = :'ev1') = 5,
  'the platform admin reads windows and locations');
select tests.throws($$insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes)
  values ('e0000000-0000-4000-8000-000000000001', '2026-12-11', '2026-12-11 16:00+08', '2026-12-11 17:00+08', 15)$$,
  '42501', 'the platform admin cannot insert a window');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '16:00', '17:00', 15)$$,
  'NW003', 'the platform admin cannot save a window');
select tests.throws($$select networking.generate_slots('90000000-0000-4000-8000-000000000002')$$,
  'NW003', 'the platform admin cannot generate slots');
select tests.throws($$insert into networking.locations (event_id, name) values ('e0000000-0000-4000-8000-000000000001', 'Sample Admin Table')$$,
  '42501', 'the platform admin cannot add a location');
with u as (update networking.locations set name = 'Admin Table' where id = :'table1' returning 1)
select tests.ok((select count(*) from u) = 0, 'the platform admin cannot rename a location');

select tests.login_anon();
select tests.throws('select * from networking.meeting_windows', '42501', 'anon cannot read meeting windows');
select tests.throws('select * from networking.slots', '42501', 'anon cannot read slots');
select tests.throws('select * from networking.locations', '42501', 'anon cannot read locations');
select tests.throws('select * from networking.availability_blocks', '42501', 'anon cannot read availability blocks');
select tests.throws($$select networking.generate_slots('90000000-0000-4000-8000-000000000002')$$, '42501', 'anon cannot call generate_slots');
select tests.throws($$select networking.attendee_busy_slots('c0000000-0000-4000-8000-000000000002')$$, '42501', 'anon cannot call attendee_busy_slots');
rollback;

-- ==========================================================================================
-- 2. Slots come only from generate_slots() (fix)
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner
select tests.throws($$insert into networking.slots (event_id, window_id, starts_at, ends_at)
  values ('e0000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002', '2026-12-11 16:00+08', '2026-12-11 16:20+08')$$,
  '42501', 'fix: an organizer cannot insert slots directly (only generate_slots creates them)');
with u as (update networking.slots set ends_at = ends_at + interval '1 hour' where id = :'slot_1300' returning 1)
select tests.ok((select count(*) from u) = 0, 'fix: an organizer cannot move a slot directly');
select tests.ok((select ends_at from networking.slots where id = :'slot_1300') = '2026-12-11 13:20+08',
  'the slot keeps its time');
select tests.ok(networking.generate_slots(:'w_free') = 6, 'generate_slots still (re)creates the slots of a window');
select networking.save_meeting_window(:'ev1', :'w_free', '2026-12-11', '13:00', '14:00', 15) as saved \gset
select tests.ok(:'saved' = :'w_free' and (select count(*) from networking.slots where window_id = :'w_free') = 4,
  'save_meeting_window still regenerates the slots (13:00-14:00 in 15 min = 4)');
with d as (delete from networking.slots where window_id = :'w_free' and starts_at = '2026-12-11 13:45+08' returning 1)
select tests.ok((select count(*) from d) = 1, 'an organizer can still delete a free slot');
select tests.throws($$delete from networking.slots where id = '$$ || :'slot_0900' || $$'$$,
  '23503', 'a slot with meetings or requests cannot be deleted');
select tests.ok(
  exists (select 1 from pg_policies where schemaname = 'networking' and tablename = 'slots' and policyname = 'slots_insert_none' and cmd = 'INSERT' and with_check = 'false')
  and exists (select 1 from pg_policies where schemaname = 'networking' and tablename = 'slots' and policyname = 'slots_update_none' and cmd = 'UPDATE' and qual = 'false')
  and not exists (select 1 from pg_policies where schemaname = 'networking' and tablename = 'slots' and policyname in ('slots_insert', 'slots_update')),
  'fix: slots have explicit deny policies for insert and update');
rollback;

-- ==========================================================================================
-- 3. Overlapping windows raise NW008
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
-- The free window is Dec 11 13:00-15:00.
select tests.throws($$insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes)
  values ('e0000000-0000-4000-8000-000000000001', '2026-12-11', '2026-12-11 13:00+08', '2026-12-11 15:00+08', 20)$$,
  'NW008', 'a window with the same times as another raises NW008');
select tests.throws($$insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes)
  values ('e0000000-0000-4000-8000-000000000001', '2026-12-11', '2026-12-11 13:30+08', '2026-12-11 14:00+08', 10)$$,
  'NW008', 'a window inside another raises NW008');
select tests.throws($$insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes)
  values ('e0000000-0000-4000-8000-000000000001', '2026-12-11', '2026-12-11 12:00+08', '2026-12-11 16:00+08', 30)$$,
  'NW008', 'a window around another raises NW008');
select tests.throws($$insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes)
  values ('e0000000-0000-4000-8000-000000000001', '2026-12-11', '2026-12-11 12:00+08', '2026-12-11 13:10+08', 10)$$,
  'NW008', 'a window that overlaps the start of another by 10 minutes raises NW008');
select tests.throws($$insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes)
  values ('e0000000-0000-4000-8000-000000000001', '2026-12-11', '2026-12-11 14:50+08', '2026-12-11 16:00+08', 10)$$,
  'NW008', 'a window that overlaps the end of another by 10 minutes raises NW008');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', null, '2026-12-11', '14:00', '15:30', 30)$$,
  'NW008', 'save_meeting_window raises NW008 for an overlapping window');

-- Moving a free window onto another one is an overlap too.
select networking.save_meeting_window(:'ev1', null, '2026-12-11', '09:00', '10:00', 15) as w_morning \gset
select tests.throws($$update networking.meeting_windows set start_at = '2026-12-11 12:00+08', end_at = '2026-12-11 14:00+08' where id = '$$ || :'w_morning' || $$'$$,
  'NW008', 'moving a window onto another raises NW008');
select tests.throws($$select networking.save_meeting_window('e0000000-0000-4000-8000-000000000001', '$$ || :'w_morning' || $$', '2026-12-11', '12:00', '14:00', 15)$$,
  'NW008', 'editing a window onto another through save_meeting_window raises NW008');
select tests.ok((select count(*) from networking.slots where window_id = :'w_morning') = 4,
  'a refused edit leaves the window''s slots as they were');

-- Touching is fine, and the rule is per event.
select networking.save_meeting_window(:'ev1', null, '2026-12-11', '15:00', '16:00', 20) as w_after \gset
select networking.save_meeting_window(:'ev1', null, '2026-12-11', '12:00', '13:00', 20) as w_before \gset
select tests.ok((select count(*) from networking.meeting_windows where id in (:'w_after', :'w_before')) = 2,
  'windows that only touch (end = start) do not overlap');
reset role;
update networking.events set starts_on = '2026-12-10', ends_on = '2026-12-11' where id = :'ev2';
insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes)
values (:'ev2', '2026-12-11', '2026-12-11 13:00+08', '2026-12-11 15:00+08', 20);
select tests.ok((select count(*) from networking.meeting_windows where event_id = :'ev2') = 1,
  'another event can have a window at the same time');
rollback;

-- The exclusion constraint backs the trigger for inserts that race each other (23P01).
begin;
alter table networking.meeting_windows disable trigger meeting_windows_no_overlap;
select tests.throws($$insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes)
  values ('e0000000-0000-4000-8000-000000000001', '2026-12-11', '2026-12-11 14:00+08', '2026-12-11 15:00+08', 20)$$,
  '23P01', 'without the trigger the exclusion constraint still refuses an overlapping window');
rollback;

-- ==========================================================================================
-- 4. Slot generation is capped (fix)
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner
-- 30 days of 10-minute slots would be 4,320 rows.
select tests.throws($$insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes)
  values ('e0000000-0000-4000-8000-000000000001', '2026-12-11', '2026-12-11 16:00+08', '2027-01-10 16:00+08', 10)$$,
  '23514', 'fix: a window of more than 500 slots cannot be saved (30 days of 10-minute slots)');
select tests.throws($$insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes)
  values ('e0000000-0000-4000-8000-000000000001', '2026-12-11', '2026-12-11 16:00+08', '2026-12-11 16:00+08'::timestamptz + interval '5010 minutes', 10)$$,
  '23514', 'fix: 501 slots are one too many');
insert into networking.meeting_windows (id, event_id, day, start_at, end_at, slot_minutes)
values ('d5000000-0000-4000-8000-000000000001', :'ev1', '2026-12-11', '2026-12-11 16:00+08',
        '2026-12-11 16:00+08'::timestamptz + interval '5000 minutes', 10);
select tests.ok(networking.generate_slots('d5000000-0000-4000-8000-000000000001') = 500,
  'a window of exactly 500 slots is allowed and generated');
select tests.throws($$update networking.meeting_windows set end_at = end_at + interval '10 minutes' where id = 'd5000000-0000-4000-8000-000000000001'$$,
  '23514', 'fix: a window cannot be stretched past 500 slots');
select tests.throws($$insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes, breaks)
  select 'e0000000-0000-4000-8000-000000000001', '2026-12-10', '2026-12-10 13:00+08', '2026-12-10 17:00+08', 10,
         jsonb_agg(jsonb_build_object('start_at', '2026-12-10 13:00+08'::timestamptz + (i * interval '10 minutes'),
                                      'end_at', '2026-12-10 13:00+08'::timestamptz + (i * interval '10 minutes') + interval '1 minute'))
  from generate_series(0, 20) as i$$,
  '23514', 'fix: a window cannot have more than 20 breaks');
insert into networking.meeting_windows (id, event_id, day, start_at, end_at, slot_minutes, breaks)
select 'd5000000-0000-4000-8000-000000000002', :'ev1', '2026-12-10', '2026-12-10 13:00+08', '2026-12-10 17:00+08', 10,
       jsonb_agg(jsonb_build_object('start_at', '2026-12-10 13:00+08'::timestamptz + (i * interval '20 minutes'),
                                    'end_at', '2026-12-10 13:00+08'::timestamptz + (i * interval '20 minutes') + interval '10 minutes'))
from generate_series(0, 11) as i;
select tests.ok(networking.generate_slots('d5000000-0000-4000-8000-000000000002') = 12,
  'a window with breaks (12 here) still generates its slots between them');
rollback;

-- A window saved before the cap existed is refused by generate_slots() itself.
begin;
alter table networking.meeting_windows drop constraint meeting_windows_max_slots;
alter table networking.meeting_windows drop constraint meeting_windows_breaks_max;
insert into networking.meeting_windows (id, event_id, day, start_at, end_at, slot_minutes)
values ('d5000000-0000-4000-8000-000000000003', :'ev1', '2026-12-11', '2026-12-11 16:00+08', '2027-01-10 16:00+08', 10);
insert into networking.meeting_windows (id, event_id, day, start_at, end_at, slot_minutes, breaks)
select 'd5000000-0000-4000-8000-000000000004', :'ev1', '2026-12-10', '2026-12-10 13:00+08', '2026-12-10 17:00+08', 10,
       jsonb_agg(jsonb_build_object('start_at', '2026-12-10 13:00+08'::timestamptz + (i * interval '10 minutes'),
                                    'end_at', '2026-12-10 13:00+08'::timestamptz + (i * interval '10 minutes') + interval '1 minute'))
from generate_series(0, 20) as i;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee: refused before the size is looked at
select tests.throws($$select networking.generate_slots('d5000000-0000-4000-8000-000000000003')$$,
  'NW003', 'an attendee gets NW003 for an oversized window (nothing about its size)');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner
select tests.throws($$select networking.generate_slots('d5000000-0000-4000-8000-000000000003')$$,
  '23514', 'fix: generate_slots refuses a window of more than 500 slots');
select tests.throws($$select networking.generate_slots('d5000000-0000-4000-8000-000000000004')$$,
  '23514', 'fix: generate_slots refuses a window with more than 20 breaks');
select tests.ok((select count(*) from networking.slots where window_id in ('d5000000-0000-4000-8000-000000000003', 'd5000000-0000-4000-8000-000000000004')) = 0,
  'fix: no slot was written for the refused windows');
rollback;

-- ==========================================================================================
-- 5. attendee_busy_slots reveals busy times, never meeting partners or locations
-- ==========================================================================================
begin;
-- 09 (hidden) and 06 (who blocked 05) have a blocked slot too.
insert into networking.availability_blocks (event_id, attendee_id, slot_id) values
  (:'ev1', 'c0000000-0000-4000-8000-000000000009', :'slot_1100'),
  (:'ev1', 'c0000000-0000-4000-8000-000000000006', :'slot_1100');

select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04 is not part of the 01-02 meeting at 09:00
select tests.ok(:'slot_0900' in (select networking.attendee_busy_slots('c0000000-0000-4000-8000-000000000002')),
  'another attendee sees that 02 is busy at 09:00 (a meeting)');
select tests.ok((select s.starts_at from networking.slots s
                 where s.id in (select networking.attendee_busy_slots('c0000000-0000-4000-8000-000000000002'))) = '2026-12-10 09:00+08',
  'the busy slot id gives the busy time (09:00-09:15), and only that');
select tests.ok((select pg_catalog.pg_get_function_result('networking.attendee_busy_slots(uuid)'::regprocedure)) = 'SETOF uuid'
  and (select p.proallargtypes is null from pg_catalog.pg_proc p where p.oid = 'networking.attendee_busy_slots(uuid)'::regprocedure),
  'attendee_busy_slots returns slot ids only: no reason, partner or location column');
select tests.ok((select count(*) from networking.meetings where slot_id = :'slot_0900') = 0,
  'another attendee cannot read the meeting in that slot (partner, location)');
select tests.ok((select count(*) from networking.meeting_participants where slot_id = :'slot_0900') = 0,
  'another attendee cannot read who takes part in that slot');
select tests.ok((select count(*) from networking.meeting_requests where slot_id = :'slot_0900') = 0,
  'another attendee cannot read the requests for that slot');
select tests.ok((select count(*) from networking.availability_blocks where attendee_id <> 'c0000000-0000-4000-8000-000000000004') = 0,
  'another attendee cannot read who blocked which slot');

-- A meeting and a block look the same: both are just the slot id.
select tests.ok(:'slot_0900' in (select networking.attendee_busy_slots('c0000000-0000-4000-8000-000000000001'))
  and :'slot_0900' in (select networking.attendee_busy_slots('c0000000-0000-4000-8000-000000000004')),
  'a slot with a meeting (01) and a blocked slot (04, own) both show as busy, nothing more');

-- Only for attendees the caller may see.
select tests.ok((select count(*) from networking.attendee_busy_slots('c0000000-0000-4000-8000-000000000009')) = 0,
  'a hidden attendee''s busy slots are not shown');
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05, blocked by 06
select tests.ok((select count(*) from networking.attendee_busy_slots('c0000000-0000-4000-8000-000000000006')) = 0,
  'the busy slots of someone who blocked you are not shown');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.ok((select count(*) from networking.attendee_busy_slots('c0000000-0000-4000-8000-000000000002')) = 0,
  'another organization sees no busy slots of this event''s attendees');
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
select tests.ok(:'slot_1100' in (select networking.attendee_busy_slots('c0000000-0000-4000-8000-000000000009')),
  'organizers of the event see busy slots, also of hidden attendees');
rollback;

-- ==========================================================================================
-- 6. Nobody blocks slots for another attendee or in another event
-- ==========================================================================================
-- Fix: a forged block for someone else used to answer NW020 when that person had a meeting in the
-- slot, and 42501 otherwise. Now it is always the same RLS answer.
begin;
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04
select tests.throws($$insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', '$$ || :'slot_0900' || $$')$$,
  '42501', 'fix: blocking a slot for someone who has a meeting in it is a plain RLS refusal (no NW020)');
select tests.throws($$insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', '$$ || :'slot_1100' || $$')$$,
  '42501', 'blocking a free slot for someone else is the same RLS refusal');
do $$
declare
  v_busy text;
  v_free text;
begin
  begin
    insert into networking.availability_blocks (event_id, attendee_id, slot_id)
    select s.event_id, 'c0000000-0000-4000-8000-000000000002', s.id from networking.slots s where s.starts_at = '2026-12-10 09:00+08';
  exception when others then v_busy := sqlstate || ' ' || sqlerrm;
  end;
  begin
    insert into networking.availability_blocks (event_id, attendee_id, slot_id)
    select s.event_id, 'c0000000-0000-4000-8000-000000000002', s.id from networking.slots s where s.starts_at = '2026-12-10 11:00+08';
  exception when others then v_free := sqlstate || ' ' || sqlerrm;
  end;
  perform tests.ok(v_busy = v_free, 'fix: the error is the same whether or not the other person has a meeting then');
end;
$$;
reset role;
select tests.ok((select count(*) from networking.meeting_requests where status = 'expired') = 0,
  'a refused block expires nobody''s requests');
rollback;

-- Own blocks: still NW020 for a slot with a meeting; blocks cannot be moved or taken over.
begin;
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 meets 01 at 09:00
select tests.throws($$insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', '$$ || :'slot_0900' || $$')$$,
  'NW020', 'the attendee themself still gets NW020 for a slot with their meeting');
insert into networking.availability_blocks (event_id, attendee_id, slot_id) values (:'ev1', 'c0000000-0000-4000-8000-000000000002', :'slot_1100');
with u as (update networking.availability_blocks set slot_id = :'slot_1115' where attendee_id = 'c0000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from u) = 0, 'an attendee cannot move their block to another slot');
with u as (update networking.availability_blocks set attendee_id = 'c0000000-0000-4000-8000-000000000003' where attendee_id = 'c0000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from u) = 0, 'an attendee cannot hand their block to someone else');
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03
with d as (delete from networking.availability_blocks where attendee_id = 'c0000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from d) = 0, 'an attendee cannot remove someone else''s block');
rollback;

-- Another event: event 2 gets a window with slots and attendee 03 also joins it.
begin;
update networking.events set starts_on = '2027-03-04', ends_on = '2027-03-05' where id = :'ev2';
insert into networking.meeting_windows (id, event_id, day, start_at, end_at, slot_minutes)
values ('d5000000-0000-4000-8000-000000000010', :'ev2', '2027-03-04', '2027-03-04 09:00+08', '2027-03-04 10:00+08', 15);
select networking.generate_slots('d5000000-0000-4000-8000-000000000010');
select s.id as e2_slot from networking.slots s where s.event_id = :'ev2' order by s.starts_at limit 1 \gset
insert into networking.attendees (id, event_id, user_id, email, name, status)
values ('c5000000-0000-4000-8000-000000000003', :'ev2', 'b0000000-0000-4000-8000-000000000013', 'attendee03@example.ph', 'Sample Attendee 03', 'joined');

select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01, only in event 1
select tests.ok((select count(*) from networking.slots where event_id = :'ev2') = 0
  and (select count(*) from networking.meeting_windows where event_id = :'ev2') = 0,
  'an attendee of event 1 cannot see event 2''s windows or slots');
select tests.throws($$insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', '$$ || :'e2_slot' || $$')$$,
  '23503', 'an attendee cannot block a slot of an event they have not joined (their row is in another event)');
select tests.throws($$insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', '$$ || :'e2_slot' || $$')$$,
  '23503', 'an attendee cannot attach another event''s slot to their own event');
select tests.throws($$insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000002', 'c5000000-0000-4000-8000-000000000003', '$$ || :'e2_slot' || $$')$$,
  '42501', 'an attendee cannot block for an attendee of another event');

select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03, in both events
select tests.throws($$insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000003', '$$ || :'e2_slot' || $$')$$,
  '23503', 'an attendee in two events cannot use their event 1 row for an event 2 slot');
insert into networking.availability_blocks (event_id, attendee_id, slot_id) values (:'ev2', 'c5000000-0000-4000-8000-000000000003', :'e2_slot');
select tests.ok((select count(*) from networking.availability_blocks where attendee_id = 'c5000000-0000-4000-8000-000000000003') = 1,
  'with their own event 2 row they can block an event 2 slot');
rollback;

-- ==========================================================================================
-- 7. Forged meeting requests do not reveal blocked slots (fix)
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03 forges a request from 02 to 04 (04 blocked 09:00)
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000004', '$$ || :'slot_0900' || $$')$$,
  '42501', 'fix: a request in someone else''s name for a blocked slot is a plain RLS refusal (no NW001)');
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000004', '$$ || :'slot_1100' || $$')$$,
  '42501', 'a request in someone else''s name for a free slot is the same RLS refusal');
rollback;

-- The sender's own request to someone they may not request (another event) does not reveal blocks either.
begin;
update networking.events set starts_on = '2027-03-04', ends_on = '2027-03-05', status = 'open' where id = :'ev2';
insert into networking.meeting_windows (id, event_id, day, start_at, end_at, slot_minutes)
values ('d5000000-0000-4000-8000-000000000010', :'ev2', '2027-03-04', '2027-03-04 09:00+08', '2027-03-04 10:00+08', 15);
select networking.generate_slots('d5000000-0000-4000-8000-000000000010');
select s.id as e2_slot from networking.slots s where s.event_id = :'ev2' order by s.starts_at limit 1 \gset
insert into networking.attendees (id, event_id, user_id, email, name, status)
values ('c5000000-0000-4000-8000-000000000003', :'ev2', 'b0000000-0000-4000-8000-000000000013', 'attendee03@example.ph', 'Sample Attendee 03', 'joined');
insert into networking.availability_blocks (event_id, attendee_id, slot_id) values (:'ev2', 'c5000000-0000-4000-8000-000000000003', :'e2_slot');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01, only in event 1
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'c5000000-0000-4000-8000-000000000003', '$$ || :'e2_slot' || $$')$$,
  '42501', 'fix: a request to an attendee of another event for their blocked slot is a plain RLS refusal (no NW001)');
rollback;

-- The real sender still gets NW001 for a blocked slot, through the API and the RPCs.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 (buyer) asks 04 (speaker), who blocked 09:00
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', '$$ || :'slot_0900' || $$')$$,
  'NW001', 'the sender''s own request for a slot the recipient blocked is still NW001');
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000004', '$$ || :'slot_0900' || $$', 'Sample')$$,
  'NW001', 'request_meeting still answers NW001 for a blocked slot');
select tests.ok(networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'Sample') is not null,
  'request_meeting still works for a free slot');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 blocks 11:15; 01 proposes it for their 09:00 meeting
insert into networking.availability_blocks (event_id, attendee_id, slot_id) values (:'ev1', 'c0000000-0000-4000-8000-000000000002', :'slot_1115');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select networking.propose_new_time('$$ || :'m_0102' || $$', '$$ || :'slot_1115' || $$', 'Sample')$$,
  'NW001', 'propose_new_time still answers NW001 for a slot the other attendee blocked');
select tests.ok(networking.propose_new_time(:'m_0102', :'slot_1100', 'Sample') is not null,
  'propose_new_time still works for a free slot');
rollback;

-- The new trigger functions cannot be called by users, and fire before the guards.
begin;
select tests.ok(not has_function_privilege('authenticated', 'networking.availability_blocks_caller_check()', 'execute')
  and not has_function_privilege('anon', 'networking.availability_blocks_caller_check()', 'execute'),
  'availability_blocks_caller_check is not executable by clients');
select tests.ok(not has_function_privilege('authenticated', 'networking.meeting_requests_sender_check()', 'execute')
  and not has_function_privilege('anon', 'networking.meeting_requests_sender_check()', 'execute'),
  'meeting_requests_sender_check is not executable by clients');
select tests.ok(
  (select array_agg(t.tgname::text order by t.tgname) from pg_catalog.pg_trigger t
   where t.tgrelid = 'networking.availability_blocks'::regclass and not t.tgisinternal)
  = array['availability_blocks_caller_check', 'availability_blocks_guard'],
  'the caller check fires before availability_blocks_guard (triggers fire in name order)');
select tests.ok(
  (select array_position(array_agg(t.tgname::text order by t.tgname), 'meeting_requests_sender_check')
        < array_position(array_agg(t.tgname::text order by t.tgname), 'meeting_requests_slot_not_blocked')
   from pg_catalog.pg_trigger t
   where t.tgrelid = 'networking.meeting_requests'::regclass and not t.tgisinternal and t.tgtype & 4 = 4),
  'the sender check fires before meeting_requests_slot_not_blocked');
rollback;
