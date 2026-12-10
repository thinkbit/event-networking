-- NET-06-3 Meeting requests (Test): who can read or change requests and meetings, the double-booking
-- guarantees as database constraints, and the NW001-NW004 answers of every entry point.
-- Runs after rls_test.sql (which creates the tests.* helpers). Each block is rolled back, so the
-- seed is left as it was.
--
-- Seed used (supabase/seed.sql): users b...(10+NN) = Sample Attendee NN (joined: 01-10), event 1 =
-- e...01 (open, org 1: owner b...01, staff b...02), org 2 owner b...03, platform admin b...04.
--   request 92..01  01 -> 02  09:00  accepted  -> meeting M1 (01 and 02)
--   request 92..03  05 -> 01  09:30  accepted  -> meeting M2 (05 and 01)
--   request 92..02  03 -> 04  09:15  pending           request 92..04  02 -> 03  declined
--   request 92..05  07 -> 08  10:00  pending
-- Attendee 06 is in neither meeting: the "stranger" of this file.

\set ON_ERROR_STOP 1
\set QUIET 1

-- Which unique index (if any) a statement violates, so a check can say WHICH guarantee holds.
create or replace function tests.violated(statement text)
returns text
language plpgsql
as $$
declare
  v_constraint text;
begin
  begin
    execute statement;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      return v_constraint;
    when others then
      return 'other:' || sqlstate;
  end;
  return 'no error';
end;
$$;
grant execute on function tests.violated(text) to anon, authenticated;

select m.id as m1 from networking.meetings m where m.request_id = '92000000-0000-4000-8000-000000000001' \gset
select m.id as m2 from networking.meetings m where m.request_id = '92000000-0000-4000-8000-000000000003' \gset
select s.id as slot_1100 from networking.slots s where s.starts_at = '2026-12-10 11:00+08' \gset
select s.id as slot_1115 from networking.slots s where s.starts_at = '2026-12-10 11:15+08' \gset
select s.id as slot_0900 from networking.slots s where s.starts_at = '2026-12-10 09:00+08' \gset
select s.id as slot_0930 from networking.slots s where s.starts_at = '2026-12-10 09:30+08' \gset

-- ==========================================================================================
-- 1. Reading: an attendee reaches only the requests and meetings they are part of
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06, not in any seed request or meeting
select tests.ok((select count(*) from networking.meeting_requests) = 0, 'a stranger reads no meeting request');
select tests.ok((select count(*) from networking.meetings) = 0, 'a stranger reads no meeting');
select tests.ok((select count(*) from networking.meeting_participants) = 0, 'a stranger reads no meeting participant row');
select tests.ok((select count(*) from networking.meeting_requests where id = '92000000-0000-4000-8000-000000000001') = 0,
  'a stranger cannot read a request by its id');
select tests.ok((select count(*) from networking.meetings where id = :'m1') = 0, 'a stranger cannot read a meeting by its id');
select tests.ok((select count(*) from networking.outbox) = 0, 'a stranger reads no outbox row (reminders carry e-mail addresses)');
select tests.ok((select count(*) from networking.audit_log) = 0, 'a stranger reads no audit row');

-- Positive controls: the people involved do see theirs, and only theirs.
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01: sender of 92..01, receiver of 92..03
select tests.ok((select count(*) from networking.meeting_requests) = 2, 'attendee 01 reads exactly the two requests they are part of');
select tests.ok((select count(*) from networking.meetings) = 2, 'attendee 01 reads exactly their two meetings');
select tests.ok((select count(*) from networking.meeting_participants where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 0,
  'attendee 01 does not read the other attendee''s participant row');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02: only in M1
select tests.ok((select count(*) from networking.meetings where id = :'m1') = 1, 'the receiver reads the meeting');
select tests.ok((select count(*) from networking.meetings where id = :'m2') = 0, 'the receiver does not read a meeting of two other people');
select tests.ok((select count(*) from networking.meeting_requests where id = '92000000-0000-4000-8000-000000000003') = 0,
  'the receiver does not read a request between two other people');
select tests.login('b0000000-0000-4000-8000-000000000017'); -- 07: pending 92..05 to 08 only
select tests.ok((select count(*) from networking.meeting_requests) = 1, 'attendee 07 reads only their own request');
select tests.ok((select count(*) from networking.meetings) = 0, 'attendee 07 has no meeting and reads none');
rollback;

begin;
-- An attendee of ANOTHER event, an organizer of another organization and anon.
insert into networking.attendees (id, event_id, user_id, email, name, status)
values ('c3000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000021',
        'summit.attendee@example.com', 'Sample Summit Attendee', 'joined');
select tests.login('b0000000-0000-4000-8000-000000000021');
select tests.ok((select count(*) from networking.meeting_requests) = 0, 'an attendee of another event reads no request');
select tests.ok((select count(*) from networking.meetings) = 0, 'an attendee of another event reads no meeting');
select tests.throws($$select networking.accept_meeting_request('92000000-0000-4000-8000-000000000002')$$, 'NW003',
  'an attendee of another event cannot accept');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.ok((select count(*) from networking.meeting_requests) = 0, 'an organizer of another organization reads no request');
select tests.ok((select count(*) from networking.meetings) = 0, 'an organizer of another organization reads no meeting');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- the event's own organizer does
select tests.ok((select count(*) from networking.meeting_requests) = 5, 'the event''s organizer reads every request of the event');
select tests.ok((select count(*) from networking.meetings) = 2, 'the event''s organizer reads every meeting of the event');
select tests.login_anon();
select tests.throws('select * from networking.meeting_requests', '42501', 'anon cannot read meeting requests');
select tests.throws('select * from networking.meetings', '42501', 'anon cannot read meetings');
select tests.throws('select * from networking.meeting_participants', '42501', 'anon cannot read meeting participants');
select tests.throws($$select networking.accept_meeting_request('92000000-0000-4000-8000-000000000002')$$, '42501', 'anon cannot accept');
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000004', '$$ || :'slot_1100' || $$', 'x')$$, '42501', 'anon cannot request');
rollback;

-- ==========================================================================================
-- 2. Changing: a stranger cannot touch requests and meetings of other people
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06
with u as (update networking.meeting_requests set message = 'tampered' where id = '92000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from u) = 0, 'a stranger cannot edit a request of other people');
with u as (update networking.meeting_requests set status = 'cancelled' where id = '92000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from u) = 0, 'a stranger cannot cancel a request of other people');
with d as (delete from networking.meeting_requests where id = '92000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from d) = 0, 'a stranger cannot delete a request of other people');
with u as (update networking.meetings set status = 'cancelled' where id = :'m1' returning 1)
select tests.ok((select count(*) from u) = 0, 'a stranger cannot cancel a meeting of other people');
with u as (update networking.meetings set location_id = '91000000-0000-4000-8000-000000000004' where id = :'m1' returning 1)
select tests.ok((select count(*) from u) = 0, 'a stranger cannot move a meeting to another table');
with d as (delete from networking.meetings where id = :'m1' returning 1)
select tests.ok((select count(*) from d) = 0, 'a stranger cannot delete a meeting of other people');
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', '$$ || :'slot_1100' || $$')$$,
  '42501', 'a stranger cannot insert a request in the name of another attendee');
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id, status)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000004', '$$ || :'slot_1100' || $$', 'accepted')$$,
  '42501', 'nobody can insert a request that is already accepted');
select tests.throws($$insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
  values ('e0000000-0000-4000-8000-000000000001', '$$ || :'slot_1100' || $$', '91000000-0000-4000-8000-000000000001',
          'c0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000004')$$,
  '42501', 'an attendee cannot book a meeting directly (only accept_meeting_request() does)');
select tests.throws($$select networking.accept_meeting_request('92000000-0000-4000-8000-000000000002')$$, 'NW003', 'a stranger cannot accept a request');
select tests.throws($$select networking.decline_meeting_request('92000000-0000-4000-8000-000000000002')$$, 'NW003', 'a stranger cannot decline a request');
select tests.throws($$select networking.cancel_meeting_request('92000000-0000-4000-8000-000000000002')$$, 'NW003', 'a stranger cannot withdraw a request');
select tests.throws($$select networking.cancel_meeting('$$ || :'m1' || $$')$$, 'NW003', 'a stranger cannot cancel a meeting');
select tests.throws($$select networking.propose_new_time('$$ || :'m1' || $$', '$$ || :'slot_1100' || $$')$$, 'NW003', 'a stranger cannot propose a new time for a meeting');
reset role;
select tests.ok((select status from networking.meeting_requests where id = '92000000-0000-4000-8000-000000000002') = 'pending'
  and (select message from networking.meeting_requests where id = '92000000-0000-4000-8000-000000000002') like 'Would love to talk%',
  'after all those attempts the request is exactly as it was');
select tests.ok((select status from networking.meetings where id = :'m1') = 'scheduled'
  and (select location_id from networking.meetings where id = :'m1') = '91000000-0000-4000-8000-000000000001',
  'after all those attempts the meeting is exactly as it was');
rollback;

-- The platform admin is read-only: they read, but cannot write.
begin;
select tests.login('b0000000-0000-4000-8000-000000000004');
select tests.ok((select count(*) from networking.meetings) = 2, 'the platform admin can read meetings');
with u as (update networking.meetings set status = 'cancelled' where id = :'m1' returning 1)
select tests.ok((select count(*) from u) = 0, 'the platform admin cannot cancel a meeting');
with u as (update networking.meeting_requests set status = 'cancelled' where id = '92000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from u) = 0, 'the platform admin cannot change a request');
select tests.throws($$select networking.accept_meeting_request('92000000-0000-4000-8000-000000000002')$$, 'NW003', 'the platform admin cannot accept a request');
rollback;

-- ==========================================================================================
-- 3. Changing: even the people involved can only do what the guards allow
-- ==========================================================================================
-- Request 92..02: 03 (sender) -> 04 (receiver), pending.
begin;
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03, the sender
select tests.throws($$select networking.accept_meeting_request('92000000-0000-4000-8000-000000000002')$$, 'NW003',
  'the sender cannot accept their own request');
select tests.throws($$update networking.meeting_requests set status = 'accepted' where id = '92000000-0000-4000-8000-000000000002'$$, 'NW004',
  'the sender cannot accept through the table either');
select tests.throws($$update networking.meeting_requests set status = 'declined' where id = '92000000-0000-4000-8000-000000000002'$$, 'NW003',
  'the sender cannot decline their own request');
select tests.throws($$update networking.meeting_requests set status = 'expired' where id = '92000000-0000-4000-8000-000000000002'$$, 'NW003',
  'the sender cannot expire their own request');
select tests.throws($$update networking.meeting_requests set message = 'changed' where id = '92000000-0000-4000-8000-000000000002'$$, '42501',
  'the sender cannot edit the message of a sent request');
select tests.throws($$update networking.meeting_requests set to_attendee_id = 'c0000000-0000-4000-8000-000000000002' where id = '92000000-0000-4000-8000-000000000002'$$, '42501',
  'the sender cannot redirect a request to somebody else');
select tests.throws($$update networking.meeting_requests set slot_id = '$$ || :'slot_1100' || $$' where id = '92000000-0000-4000-8000-000000000002'$$, '42501',
  'the sender cannot move a request to another slot');
with d as (delete from networking.meeting_requests where id = '92000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from d) = 0, 'the sender cannot delete a request (they withdraw it)');

select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04, the receiver
select tests.throws($$update networking.meeting_requests set status = 'accepted' where id = '92000000-0000-4000-8000-000000000002'$$, 'NW004',
  'the receiver cannot accept through the table (use accept_meeting_request())');
select tests.throws($$update networking.meeting_requests set status = 'cancelled' where id = '92000000-0000-4000-8000-000000000002'$$, 'NW003',
  'the receiver cannot cancel the sender''s request (they decline it)');
select tests.throws($$update networking.meeting_requests set from_attendee_id = 'c0000000-0000-4000-8000-000000000006' where id = '92000000-0000-4000-8000-000000000002'$$, '42501',
  'the receiver cannot change who sent the request');
select tests.throws($$select networking.cancel_meeting_request('92000000-0000-4000-8000-000000000002')$$, 'NW003',
  'the receiver cannot withdraw the sender''s request');
select tests.throws($$select networking.accept_meeting_request('92000000-0000-4000-8000-000000000003')$$, 'NW003',
  'the receiver cannot accept a request addressed to somebody else');
rollback;

-- Meeting M1 (01 and 02): participants may cancel it, and nothing else.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.throws($$update networking.meetings set location_id = '91000000-0000-4000-8000-000000000004' where id = '$$ || :'m1' || $$'$$, '42501',
  'a participant cannot choose or change the table through the API');
select tests.throws($$update networking.meetings set slot_id = '$$ || :'slot_1100' || $$' where id = '$$ || :'m1' || $$'$$, '42501',
  'a participant cannot move the meeting through the table (they propose a new time)');
select tests.throws($$update networking.meetings set attendee_b = 'c0000000-0000-4000-8000-000000000006' where id = '$$ || :'m1' || $$'$$, '42501',
  'a participant cannot swap the other attendee');
select tests.throws($$update networking.meetings set request_id = '92000000-0000-4000-8000-000000000002' where id = '$$ || :'m1' || $$'$$, '42501',
  'a participant cannot re-link the meeting to another request');
select tests.throws($$update networking.meetings set status = 'held' where id = '$$ || :'m1' || $$'$$, 'NW004',
  'a participant cannot mark the meeting held');
with d as (delete from networking.meetings where id = :'m1' returning 1)
select tests.ok((select count(*) from d) = 0, 'a participant cannot delete a meeting');
update networking.meetings set status = 'cancelled' where id = :'m1';
select tests.ok((select status from networking.meetings where id = :'m1') = 'cancelled', 'a participant can cancel the meeting');
select tests.throws($$update networking.meetings set status = 'scheduled' where id = '$$ || :'m1' || $$'$$, 'NW004',
  'a cancelled meeting cannot be brought back by an attendee');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02: not a organizer either
select tests.throws($$update networking.meetings set location_id = '91000000-0000-4000-8000-000000000004' where id = '$$ || :'m1' || $$'$$, '42501',
  'the other participant cannot choose the table through the API either');
rollback;

-- The table is never an input of the RPCs that book or move a meeting.
select tests.ok(
  not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'networking'::regnamespace
      and p.proname in ('request_meeting', 'accept_meeting_request', 'decline_meeting_request', 'cancel_meeting_request', 'cancel_meeting', 'propose_new_time')
      and exists (select 1 from unnest(coalesce(p.proargnames, '{}'::text[])) n where n ilike '%location%' or n ilike '%from%' or n ilike '%sender%')
  ),
  'no request or meeting function takes a location or a sender as an argument');
select tests.ok(
  not exists (select 1 from pg_proc p where p.pronamespace = 'networking'::regnamespace
    and p.proname in ('request_meeting', 'accept_meeting_request', 'decline_meeting_request', 'cancel_meeting_request', 'cancel_meeting', 'propose_new_time')
    and (not p.prosecdef or p.proconfig is null or not ('search_path=""' = any (p.proconfig)))),
  'every request and meeting function is SECURITY DEFINER with an empty search_path');
select tests.ok(
  not exists (select 1 from pg_proc p where p.pronamespace = 'networking'::regnamespace
    and p.proname in ('request_meeting', 'accept_meeting_request', 'decline_meeting_request', 'cancel_meeting_request', 'cancel_meeting', 'propose_new_time')
    and (has_function_privilege('anon', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute'))),
  'every request and meeting function is callable by signed-in users and never by anon');

-- ==========================================================================================
-- 4. No double-booking: the database refuses it, whoever writes (constraints, not app checks)
-- ==========================================================================================
begin;
reset role;
insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
values ('e0000000-0000-4000-8000-000000000001', :'slot_1100', '91000000-0000-4000-8000-000000000001',
        'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004');
select tests.ok(tests.violated($$insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
  values ('e0000000-0000-4000-8000-000000000001', '$$ || :'slot_1100' || $$', '91000000-0000-4000-8000-000000000002',
          'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002')$$) = 'meeting_participants_attendee_slot_key',
  'nobody can have two scheduled meetings in one slot (same attendee, first position)');
select tests.ok(tests.violated($$insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
  values ('e0000000-0000-4000-8000-000000000001', '$$ || :'slot_1100' || $$', '91000000-0000-4000-8000-000000000002',
          'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000004')$$) = 'meeting_participants_attendee_slot_key',
  'nobody can have two scheduled meetings in one slot (same attendee, second position)');
select tests.ok(tests.violated($$insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
  values ('e0000000-0000-4000-8000-000000000001', '$$ || :'slot_1100' || $$', '91000000-0000-4000-8000-000000000001',
          'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000002')$$) = 'meetings_location_slot_key',
  'no location hosts two scheduled meetings in one slot');
select tests.ok(tests.violated($$insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
  values ('e0000000-0000-4000-8000-000000000001', '$$ || :'slot_1115' || $$', '91000000-0000-4000-8000-000000000001',
          'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004')$$) = 'no error',
  'control: the same people and table are fine in another slot');
select tests.ok(tests.violated($$insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
  values ('e0000000-0000-4000-8000-000000000001', '$$ || :'slot_1100' || $$', '91000000-0000-4000-8000-000000000002',
          'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000006')$$) = 'no error',
  'control: two other people at another table in the same slot are fine');
-- Moving a meeting cannot create a clash either (organizers may move meetings).
select tests.ok(tests.violated($$update networking.meetings set slot_id = '$$ || :'slot_1100' || $$', location_id = '91000000-0000-4000-8000-000000000003'
  where id = '$$ || :'m1' || $$'$$) = 'meeting_participants_attendee_slot_key',
  'moving a meeting onto a slot where one attendee is busy is refused');
select tests.ok(tests.violated($$update networking.meetings set slot_id = '$$ || :'slot_1115' || $$', location_id = '91000000-0000-4000-8000-000000000001'
  where attendee_a = 'c0000000-0000-4000-8000-000000000003' and slot_id = '$$ || :'slot_1100' || $$'$$) = 'meetings_location_slot_key',
  'moving a meeting onto a table that is taken in the new slot is refused');
-- A cancelled meeting frees both.
update networking.meetings set status = 'cancelled' where attendee_a = 'c0000000-0000-4000-8000-000000000001' and slot_id = :'slot_1100';
select tests.ok(tests.violated($$insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
  values ('e0000000-0000-4000-8000-000000000001', '$$ || :'slot_1100' || $$', '91000000-0000-4000-8000-000000000001',
          'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002')$$) = 'no error',
  'after a cancel the same attendee and the same table can be booked again in that slot');
rollback;

-- Through the function, with no other writer: the second accept of a slot answers NW001 / NW004, never a second meeting.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 asks 04 for 11:00; 03 asks 04 for 11:00
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'Sample first') as r1 \gset
select tests.login('b0000000-0000-4000-8000-000000000013');
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'Sample second') as r2 \gset
select tests.login('b0000000-0000-4000-8000-000000000014');
select networking.accept_meeting_request(:'r1') as booked \gset
select tests.throws($$select networking.accept_meeting_request('$$ || :'r2' || $$')$$, 'NW004',
  'the receiver''s second request for the same slot expired when the first was accepted');
reset role;
select tests.ok((select count(*) from networking.meetings where slot_id = :'slot_1100' and status = 'scheduled') = 1,
  'exactly one meeting exists in that slot');
select tests.ok((select count(*) from networking.meeting_participants where slot_id = :'slot_1100' and attendee_id = 'c0000000-0000-4000-8000-000000000004' and status = 'scheduled') = 1,
  'the receiver is in exactly one scheduled meeting in that slot');
rollback;

-- ==========================================================================================
-- 5. NW001, NW002, NW003 and NW004 from every entry point that can raise them
-- ==========================================================================================
-- NW001: one of the two is busy in the slot (a meeting, or a blocked slot).
begin;
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04 asks 01 for 09:30, when 01 meets 05 (M2)
select networking.request_meeting('c0000000-0000-4000-8000-000000000001', :'slot_0930', 'Sample busy') as r_busy_receiver \gset
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select networking.accept_meeting_request('$$ || :'r_busy_receiver' || $$')$$, 'NW001', 'NW001: the receiver already has a meeting in the slot');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 asks 04 for 09:00: 04 blocked that slot, 01 meets 02
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_0900', 'Sample blocked') as r_blocked \gset
select tests.login('b0000000-0000-4000-8000-000000000014');
select tests.throws($$select networking.accept_meeting_request('$$ || :'r_blocked' || $$')$$, 'NW001', 'NW001: a blocked slot or a meeting of the sender');
rollback;

-- NW002: every table is taken (here: out of use), for a new request and for a proposal.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'Sample tables') as r_full \gset
select networking.propose_new_time(:'m2', :'slot_1115', 'Sample new time') as p_full \gset
select tests.login('b0000000-0000-4000-8000-000000000001');
update networking.locations set active = false where event_id = 'e0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000014');
select tests.throws($$select networking.accept_meeting_request('$$ || :'r_full' || $$')$$, 'NW002', 'NW002: no free table for a new meeting');
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05, the other attendee of M2, accepts 01's proposal
select tests.throws($$select networking.accept_meeting_request('$$ || :'p_full' || $$')$$, 'NW002', 'NW002: no free table for a moved meeting');
reset role;
select tests.ok((select status from networking.meeting_requests where id = :'r_full') = 'pending', 'a request that hit NW002 stays pending');
rollback;

-- NW003: not allowed.
begin;
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000003', '$$ || :'slot_1100' || $$', 'x')$$, 'NW003', 'NW003: no group rule between two buyers');
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000006', '$$ || :'slot_1100' || $$', 'x')$$, 'NW003', 'NW003: yourself');
select tests.throws($$select networking.accept_meeting_request('92000000-0000-4000-8000-000000000002')$$, 'NW003', 'NW003: accepting a request that is not yours');
select tests.throws($$select networking.decline_meeting_request('92000000-0000-4000-8000-000000000002')$$, 'NW003', 'NW003: declining a request that is not yours');
select tests.throws($$select networking.cancel_meeting('$$ || :'m1' || $$')$$, 'NW003', 'NW003: cancelling a meeting that is not yours');
select tests.throws($$select networking.propose_new_time('$$ || :'m1' || $$', '$$ || :'slot_1100' || $$')$$, 'NW003', 'NW003: proposing a time for a meeting that is not yours');
select tests.throws($$select networking.cancel_meeting_request('92000000-0000-4000-8000-000000000002')$$, 'NW003', 'NW003: withdrawing a request that is not yours');
rollback;

-- NW004: already answered, cancelled or expired.
begin;
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02: 92..01 is accepted, 92..04 declined (02 -> 03)
select tests.throws($$select networking.accept_meeting_request('92000000-0000-4000-8000-000000000001')$$, 'NW004', 'NW004: accepting an accepted request');
select tests.throws($$select networking.decline_meeting_request('92000000-0000-4000-8000-000000000001')$$, 'NW004', 'NW004: declining an accepted request');
select tests.throws($$select networking.cancel_meeting_request('92000000-0000-4000-8000-000000000004')$$, 'NW004', 'NW004: withdrawing a declined request');
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03 received 92..04
select tests.throws($$select networking.accept_meeting_request('92000000-0000-4000-8000-000000000004')$$, 'NW004', 'NW004: accepting a declined request');
select tests.login('b0000000-0000-4000-8000-000000000012');
select networking.cancel_meeting(:'m1');
select tests.throws($$select networking.cancel_meeting('$$ || :'m1' || $$')$$, 'NW004', 'NW004: cancelling a meeting twice');
select tests.throws($$select networking.propose_new_time('$$ || :'m1' || $$', '$$ || :'slot_1100' || $$')$$, 'NW004', 'NW004: proposing a time for a cancelled meeting');
rollback;
