-- NET-05-2 Slots & locations (Complete): attendee availability.
-- Runs after rls_test.sql (which creates the tests.* helpers). Each block is rolled back.
--
-- Seed (supabase/seed.sql), event 1 = e...01 (open, Asia/Manila), users b...(10+NN) = attendee NN:
--   01 buyer, 02 seller, 03 buyer, 04 seller (blocked at 09:00), 05 sponsor, 06 buyer.
--   01 and 02 meet at 09:00, 05 and 01 at 09:30. Free slots on Dec 10: 11:00-11:45 (+08).

\set ON_ERROR_STOP 1
\set QUIET 1

select s.id as slot_0900 from networking.slots s where s.starts_at = '2026-12-10 09:00+08' \gset
select s.id as slot_0930 from networking.slots s where s.starts_at = '2026-12-10 09:30+08' \gset
select s.id as slot_1100 from networking.slots s where s.starts_at = '2026-12-10 11:00+08' \gset
select s.id as slot_1115 from networking.slots s where s.starts_at = '2026-12-10 11:15+08' \gset
select s.id as slot_1130 from networking.slots s where s.starts_at = '2026-12-10 11:30+08' \gset
select m.id as m_0102 from networking.meetings m
  where m.slot_id = :'slot_0900' and m.attendee_a = 'c0000000-0000-4000-8000-000000000001' \gset

-- ==========================================================================================
-- 1. Blocking and unblocking own slots
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04
insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', :'slot_1100');
select tests.ok((select count(*) from networking.availability_blocks where attendee_id = 'c0000000-0000-4000-8000-000000000004') = 2,
  'an attendee blocks a free slot and reads their own blocked slots');
select tests.ok(:'slot_1100' in (select networking.attendee_busy_slots('c0000000-0000-4000-8000-000000000004')),
  'a blocked slot is in the attendee''s own busy slots');
select tests.throws($$insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', '$$ || :'slot_1100' || $$')$$,
  '23505', 'the same slot cannot be blocked twice');
select tests.throws($$insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', '$$ || :'slot_1115' || $$')$$,
  '42501', 'an attendee cannot block a slot for someone else');
delete from networking.availability_blocks where attendee_id = 'c0000000-0000-4000-8000-000000000004' and slot_id = :'slot_1100';
select tests.ok(:'slot_1100' not in (select networking.attendee_busy_slots('c0000000-0000-4000-8000-000000000004')),
  'unblocking makes the slot free again');
rollback;

-- Someone else cannot unblock my slot (RLS: the delete matches nothing).
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
delete from networking.availability_blocks where attendee_id = 'c0000000-0000-4000-8000-000000000004';
reset role;
select tests.ok((select count(*) from networking.availability_blocks where attendee_id = 'c0000000-0000-4000-8000-000000000004') = 1,
  'another attendee cannot delete someone''s blocked slot');
rollback;

-- ==========================================================================================
-- 2. A slot with a confirmed meeting cannot be blocked (NW020: cancel it first)
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 meets 02 at 09:00
select tests.throws($$insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', '$$ || :'slot_0900' || $$')$$,
  'NW020', 'blocking a slot with a scheduled meeting is rejected with NW020');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02, the other attendee of that meeting
select tests.throws($$insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', '$$ || :'slot_0900' || $$')$$,
  'NW020', 'the other attendee of the meeting cannot block that slot either');
select networking.cancel_meeting(:'m_0102');
insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', :'slot_0900');
select tests.ok((select count(*) from networking.availability_blocks
  where attendee_id = 'c0000000-0000-4000-8000-000000000002' and slot_id = :'slot_0900') = 1,
  'once the meeting is cancelled the slot can be blocked');
rollback;

-- ==========================================================================================
-- 3. Blocked slots cannot be requested by others
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 buyer asks 04 seller for 09:00, blocked by 04 (seed)
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000004', '$$ || :'slot_0900' || $$', 'Sample')$$,
  'NW001', 'a request for a slot the receiver blocked fails with NW001 (same answer as a meeting)');
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', '$$ || :'slot_0900' || $$')$$,
  'NW001', 'a direct insert of a request for a blocked slot fails with NW001');

-- A proposal for a new time is a request too.
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 blocks 11:15
insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', :'slot_1115');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 proposes 11:15 for the 09:00 meeting with 02
select tests.throws($$select networking.propose_new_time('$$ || :'m_0102' || $$', '$$ || :'slot_1115' || $$', 'Sample')$$,
  'NW001', 'a new time cannot be proposed in a slot the other attendee blocked');
select tests.ok(networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'Sample') is not null,
  'a slot the receiver did not block can still be requested');
rollback;

-- Blocking a slot expires the attendee's pending requests (sent and received) for it.
begin;
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03 buyer asks 04 seller for 11:30
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1130', 'Sample') as r_in \gset
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04 asks 01 for 11:30, then blocks it
select networking.request_meeting('c0000000-0000-4000-8000-000000000001', :'slot_1130', 'Sample') as r_out \gset
select networking.request_meeting('c0000000-0000-4000-8000-000000000001', :'slot_1100', 'Sample') as r_other \gset
insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', :'slot_1130');
reset role;
select tests.ok((select status from networking.meeting_requests where id = :'r_in') = 'expired',
  'blocking a slot expires the pending requests received for it');
select tests.ok((select status from networking.meeting_requests where id = :'r_out') = 'expired',
  'blocking a slot expires the pending requests sent for it');
select tests.ok((select status from networking.meeting_requests where id = :'r_other') = 'pending',
  'requests for other slots stay pending');
rollback;

-- ==========================================================================================
-- 4. Others see only whether a slot is free, never why
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 looks at 04 (blocked at 09:00) and 02 (meeting at 09:00)
select tests.ok((select count(*) from networking.availability_blocks where attendee_id = 'c0000000-0000-4000-8000-000000000004') = 0,
  'another attendee cannot read someone''s blocked slots');
select tests.ok(:'slot_0900' in (select networking.attendee_busy_slots('c0000000-0000-4000-8000-000000000004')),
  'another attendee sees a blocked slot as busy');
select tests.ok(:'slot_0900' in (select networking.attendee_busy_slots('c0000000-0000-4000-8000-000000000002')),
  'another attendee sees a slot with a meeting as busy');
select tests.ok(
  (select pg_catalog.format_type(p.prorettype, null) from pg_catalog.pg_proc p
   where p.oid = 'networking.attendee_busy_slots(uuid)'::regprocedure) = 'uuid'
  and (select p.proretset from pg_catalog.pg_proc p where p.oid = 'networking.attendee_busy_slots(uuid)'::regprocedure),
  'attendee_busy_slots returns slot ids only (no reason, no other person, no table)');
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04 is not part of the 01-02 meeting
select tests.ok((select count(*) from networking.meetings where id = :'m_0102') = 0,
  'another attendee cannot read who someone meets in a busy slot');
select tests.ok((select count(*) from networking.meeting_participants where slot_id = :'slot_0900'
  and attendee_id = 'c0000000-0000-4000-8000-000000000002') = 0,
  'another attendee cannot read someone''s meeting participation');
rollback;

-- Organizers read the blocked slots of their event's attendees; platform admins read too.
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
select tests.ok((select count(*) from networking.availability_blocks where event_id = 'e0000000-0000-4000-8000-000000000001') >= 1,
  'organizers can read blocked slots of their event');
select tests.throws($$insert into networking.availability_blocks (event_id, attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', '$$ || :'slot_1115' || $$')$$,
  '42501', 'organizers cannot block slots for attendees');
rollback;

-- Internal trigger functions cannot be called by users.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok(not has_function_privilege('authenticated', 'networking.availability_blocks_guard()', 'execute'),
  'availability_blocks_guard is not executable by signed-in users');
select tests.ok(not has_function_privilege('authenticated', 'networking.meeting_requests_slot_not_blocked()', 'execute'),
  'meeting_requests_slot_not_blocked is not executable by signed-in users');
rollback;
