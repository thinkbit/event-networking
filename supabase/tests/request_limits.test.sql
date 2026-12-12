-- NET-06-5 Meeting requests (Stretch): request limits and organizer booking.
-- Runs after rls_test.sql (which creates the tests.* helpers). Each block is rolled back, so the
-- seed is left as it was; the future time slots created below are removed again at the end.
--
-- Seed used (supabase/seed.sql): users b...(10+NN) = Sample Attendee NN (joined: 01-10, 11-12 invited),
-- event 1 = e...01 (open, org 1: owner b...01, staff b...02), org 2 owner b...03, platform admin b...04.
-- Groups: 01/03/06 buyers, 02 seller, 04 speaker, 05/10 sponsors, 09 hidden. Group rules: buyers may
-- meet sellers, sponsors and speakers; sellers may meet speakers. Locations: Tables 1-4 and Sponsor
-- Booth A (reserved for sponsors). Attendee 06 sends every request below: they have no seed requests.
--
-- The seed slots are in the past by now, so this file builds its own slots: six 30-minute slots
-- 400 days from now (f1..f6) and one slot 400 days ago (p1), all in the event time zone.

\set ON_ERROR_STOP 1
\set QUIET 1

\set ev 'e0000000-0000-4000-8000-000000000001'
\set f1 'd9100000-0000-4000-8000-000000000001'
\set f2 'd9100000-0000-4000-8000-000000000002'
\set f3 'd9100000-0000-4000-8000-000000000003'
\set f4 'd9100000-0000-4000-8000-000000000004'
\set f5 'd9100000-0000-4000-8000-000000000005'
\set f6 'd9100000-0000-4000-8000-000000000006'
\set p1 'd9100000-0000-4000-8000-0000000000a1'

-- Windows must lie within the event dates: widen them for this file and restore them at the end.
select starts_on as orig_starts, ends_on as orig_ends from networking.events where id = :'ev' \gset
update networking.events
set starts_on = (pg_catalog.now() at time zone 'Asia/Manila')::date - 401,
    ends_on = (pg_catalog.now() at time zone 'Asia/Manila')::date + 401
where id = :'ev';

insert into networking.meeting_windows (id, event_id, day, start_at, end_at, slot_minutes) values
  ('d9000000-0000-4000-8000-000000000001', :'ev',
   (pg_catalog.now() at time zone 'Asia/Manila')::date + 400,
   (((pg_catalog.now() at time zone 'Asia/Manila')::date + 400)::text || ' 10:00+08')::timestamptz,
   (((pg_catalog.now() at time zone 'Asia/Manila')::date + 400)::text || ' 13:00+08')::timestamptz, 30),
  ('d9000000-0000-4000-8000-000000000002', :'ev',
   (pg_catalog.now() at time zone 'Asia/Manila')::date - 400,
   (((pg_catalog.now() at time zone 'Asia/Manila')::date - 400)::text || ' 10:00+08')::timestamptz,
   (((pg_catalog.now() at time zone 'Asia/Manila')::date - 400)::text || ' 10:30+08')::timestamptz, 30);

insert into networking.slots (id, event_id, window_id, starts_at, ends_at)
select ('d9100000-0000-4000-8000-00000000000' || i)::uuid, :'ev', w.id,
       w.start_at + (i - 1) * interval '30 minutes', w.start_at + i * interval '30 minutes'
from networking.meeting_windows w, generate_series(1, 6) as i
where w.id = 'd9000000-0000-4000-8000-000000000001';
insert into networking.slots (id, event_id, window_id, starts_at, ends_at)
select :'p1', :'ev', w.id, w.start_at, w.end_at
from networking.meeting_windows w where w.id = 'd9000000-0000-4000-8000-000000000002';

-- ==========================================================================================
-- 1. The limits table: who reads and who writes
-- ==========================================================================================
begin;
insert into networking.request_limits (event_id, max_requests_per_day, max_pending_requests) values (:'ev', 5, 3);

select tests.login('b0000000-0000-4000-8000-000000000016'); -- attendee 06
select tests.ok((select count(*) from networking.request_limits) = 1, 'an attendee of the event reads the limits (the app names them)');
select tests.throws($$insert into networking.request_limits (event_id) values ('e0000000-0000-4000-8000-000000000002')$$, '42501',
  'an attendee cannot insert limits');
update networking.request_limits set max_requests_per_day = 99;
delete from networking.request_limits;
reset role;
select tests.ok((select max_requests_per_day from networking.request_limits) = 5,
  'an attendee cannot change or delete the limits (no row is touched)');

select tests.login('b0000000-0000-4000-8000-000000000002'); -- staff
select tests.ok((select count(*) from networking.request_limits) = 1, 'staff read the limits');
update networking.request_limits set max_requests_per_day = 99;
delete from networking.request_limits;
reset role;
select tests.ok((select max_requests_per_day from networking.request_limits) = 5, 'staff cannot change or delete the limits');

select tests.login('b0000000-0000-4000-8000-000000000003'); -- owner of the other organization
select tests.ok((select count(*) from networking.request_limits) = 0, 'an organizer of another organization reads no limits');
update networking.request_limits set max_requests_per_day = 99;
reset role;
select tests.ok((select max_requests_per_day from networking.request_limits) = 5, 'another organization cannot change the limits');

select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin: read-only
select tests.ok((select count(*) from networking.request_limits) = 1, 'a platform admin reads the limits');
update networking.request_limits set max_requests_per_day = 99;
reset role;
select tests.ok((select max_requests_per_day from networking.request_limits) = 5, 'a platform admin cannot change the limits');

select tests.login_anon();
select tests.throws('select * from networking.request_limits', '42501', 'anon cannot read the limits');
reset role;

-- Owner: writes are stamped by the server and audited.
select tests.login('b0000000-0000-4000-8000-000000000001');
update networking.request_limits set max_requests_per_day = 4, max_pending_requests = null,
  updated_by = 'b0000000-0000-4000-8000-000000000004', updated_at = '2000-01-01';
select tests.ok((select max_requests_per_day = 4 and max_pending_requests is null from networking.request_limits), 'the owner changes the limits');
select tests.ok((select updated_by = 'b0000000-0000-4000-8000-000000000001' and updated_at > now() - interval '1 minute'
                 from networking.request_limits), 'updated_by and updated_at come from the server');
select tests.throws($$update networking.request_limits set max_requests_per_day = 0$$, '23514', 'a limit of 0 is refused');
select tests.throws($$update networking.request_limits set max_pending_requests = 101$$, '23514', 'a limit above 100 is refused');
reset role;
select tests.ok((select count(*) from networking.audit_log where action = 'request_limits.updated' and event_id = :'ev' and before is not null) = 1,
  'a change to the limits writes one audit row');
select tests.ok((select (before ->> 'max_requests_per_day')::int = 5 and (after ->> 'max_requests_per_day')::int = 4
                 from networking.audit_log where action = 'request_limits.updated' and event_id = :'ev' and before is not null),
  'the audit row has the old and the new values');
update networking.request_limits set max_requests_per_day = 4; -- same values: nothing to audit
select tests.ok((select count(*) from networking.audit_log where action = 'request_limits.updated' and event_id = :'ev' and before is not null) = 1,
  'saving the same values writes no new audit row');
rollback;

begin;
-- A new row by an owner (no row yet), and removing limits again.
select tests.login('b0000000-0000-4000-8000-000000000001');
insert into networking.request_limits (event_id, max_requests_per_day) values (:'ev', 3);
select tests.ok((select count(*) from networking.request_limits where max_pending_requests is null) = 1, 'the owner inserts limits; an empty one means no limit');
delete from networking.request_limits;
select tests.ok((select count(*) from networking.request_limits) = 0, 'the owner removes the limits');
reset role;
select tests.ok((select count(*) from networking.audit_log where action = 'request_limits.updated' and event_id = :'ev') = 2,
  'inserting and removing limits are both audited');
rollback;

-- ==========================================================================================
-- 2. Limits are enforced by the database
-- ==========================================================================================
begin;
-- No row at all: no limit.
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'f1')) is not null, 'no limits row: request 1');
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'f2')) is not null, 'no limits row: request 2');
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'f3')) is not null, 'no limits row: request 3');
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'f4')) is not null, 'no limits row: request 4');
reset role;
-- A row with both limits empty: still no limit.
insert into networking.request_limits (event_id) values (:'ev');
select tests.login('b0000000-0000-4000-8000-000000000016');
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'f5')) is not null, 'empty limits: request 5');
rollback;

-- Per day -------------------------------------------------------------------------------------
begin;
insert into networking.request_limits (event_id, max_requests_per_day) values (:'ev', 2);
select tests.login('b0000000-0000-4000-8000-000000000016');
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'f1')) is not null, 'per day: first request passes');
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'f1')) is not null, 'per day: second request passes');
select tests.throws(format($$select networking.request_meeting('c0000000-0000-4000-8000-000000000010', %L)$$, :'f1'), 'NW016',
  'per day: the third request through the function is refused');
select tests.throws(format($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  values (%L, 'c0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000010', %L)$$, :'ev', :'f2'), 'NW016',
  'per day: a direct insert over the limit is refused too');
select tests.ok((select count(*) from networking.meeting_requests where from_attendee_id = 'c0000000-0000-4000-8000-000000000006') = 2,
  'per day: the refused requests were not stored');

-- Withdrawing a request does not give the day back.
select networking.cancel_meeting_request(id) from networking.meeting_requests
 where from_attendee_id = 'c0000000-0000-4000-8000-000000000006' and slot_id = :'f1' and to_attendee_id = 'c0000000-0000-4000-8000-000000000002';
select tests.throws(format($$select networking.request_meeting('c0000000-0000-4000-8000-000000000010', %L)$$, :'f1'), 'NW016',
  'per day: a cancelled request still counts for the day');

-- Other attendees have their own count.
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000010', :'f1')) is not null,
  'per day: another attendee is not affected by 06''s count');
reset role;

-- The day is the event''s day (Asia/Manila), not the UTC day.
update networking.meeting_requests
set created_at = ((pg_catalog.date_trunc('day', now() at time zone 'Asia/Manila')) at time zone 'Asia/Manila') - interval '1 second'
where from_attendee_id = 'c0000000-0000-4000-8000-000000000006';
select tests.login('b0000000-0000-4000-8000-000000000016');
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000010', :'f1')) is not null,
  'per day: requests sent one second before local midnight belong to yesterday');
reset role;
update networking.meeting_requests
set created_at = (pg_catalog.date_trunc('day', now() at time zone 'Asia/Manila')) at time zone 'Asia/Manila'
where from_attendee_id = 'c0000000-0000-4000-8000-000000000006' and to_attendee_id <> 'c0000000-0000-4000-8000-000000000010';
select tests.login('b0000000-0000-4000-8000-000000000016');
select tests.throws(format($$select networking.request_meeting('c0000000-0000-4000-8000-000000000004', %L)$$, :'f3'), 'NW016',
  'per day: requests sent exactly at local midnight belong to today');
rollback;

-- Pending at once -----------------------------------------------------------------------------
begin;
-- A pending request for a slot that has ended does not count against the limit.
insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
values (:'ev', 'c0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000002', :'p1');
insert into networking.request_limits (event_id, max_pending_requests) values (:'ev', 2);
select tests.login('b0000000-0000-4000-8000-000000000016');
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'f1')) is not null,
  'pending: first request passes (the one for a slot that ended does not count)');
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'f1')) is not null, 'pending: second request passes');
select tests.throws(format($$select networking.request_meeting('c0000000-0000-4000-8000-000000000010', %L)$$, :'f1'), 'NW017',
  'pending: the third request through the function is refused');
select tests.throws(format($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  values (%L, 'c0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000010', %L)$$, :'ev', :'f2'), 'NW017',
  'pending: a direct insert over the limit is refused too');

-- Answering or withdrawing frees a place; the limit is about requests waiting for an answer.
select networking.cancel_meeting_request(id) from networking.meeting_requests
 where from_attendee_id = 'c0000000-0000-4000-8000-000000000006' and slot_id = :'f1' and to_attendee_id = 'c0000000-0000-4000-8000-000000000002';
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000010', :'f1')) is not null,
  'pending: withdrawing a request frees a place');
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04 declines the request from 06
select networking.decline_meeting_request(id) from networking.meeting_requests
 where from_attendee_id = 'c0000000-0000-4000-8000-000000000006' and to_attendee_id = 'c0000000-0000-4000-8000-000000000004';
select tests.login('b0000000-0000-4000-8000-000000000016');
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'f2')) is not null,
  'pending: a declined request frees a place');
select tests.throws(format($$select networking.request_meeting('c0000000-0000-4000-8000-000000000004', %L)$$, :'f2'), 'NW017',
  'pending: full again');
reset role;

-- A request whose slot has ended stops counting.
update networking.meeting_requests set slot_id = :'p1'
 where from_attendee_id = 'c0000000-0000-4000-8000-000000000006' and status = 'pending' and to_attendee_id = 'c0000000-0000-4000-8000-000000000010';
select tests.login('b0000000-0000-4000-8000-000000000016');
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'f2')) is not null,
  'pending: a request for a slot that has ended stops counting');
rollback;

-- Both limits, proposals, and what the limits do not touch ----------------------------------
begin;
insert into networking.request_limits (event_id, max_requests_per_day, max_pending_requests) values (:'ev', 2, 1);
select tests.login('b0000000-0000-4000-8000-000000000016');
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'f1')) is not null, 'both: first request passes');
select tests.throws(format($$select networking.request_meeting('c0000000-0000-4000-8000-000000000004', %L)$$, :'f1'), 'NW017',
  'both: the pending limit applies first when only it is reached');
select networking.cancel_meeting_request(id) from networking.meeting_requests where from_attendee_id = 'c0000000-0000-4000-8000-000000000006';
select tests.ok((select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'f1')) is not null, 'both: second request passes after the first was withdrawn');
select networking.cancel_meeting_request(id) from networking.meeting_requests
 where from_attendee_id = 'c0000000-0000-4000-8000-000000000006' and to_attendee_id = 'c0000000-0000-4000-8000-000000000004';
select tests.throws(format($$select networking.request_meeting('c0000000-0000-4000-8000-000000000010', %L)$$, :'f1'), 'NW016',
  'both: the daily limit is the one named when it is reached');

-- Proposing a new time for an existing meeting is neither limited nor counted.
reset role;
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000002', :'f3') as bk \gset
select tests.login('b0000000-0000-4000-8000-000000000016');
select tests.ok((select networking.propose_new_time(:'bk', :'f4')) is not null, 'a proposal for a new time passes while both limits are reached');
reset role;
select tests.ok((select count(*) from networking.meeting_requests where from_attendee_id = 'c0000000-0000-4000-8000-000000000006'
                   and reschedules_meeting_id is null) = 2, 'only real requests were counted');
rollback;

-- ==========================================================================================
-- 3. Organizer booking
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- staff of org 1 may book
select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', :'f1') as bk \gset
select tests.ok(:'bk' is not null, 'staff book a meeting for two attendees');
reset role;
select tests.ok((select booked_by_organizer and request_id is null and status = 'scheduled' and slot_id = :'f1'
                        and created_by = 'b0000000-0000-4000-8000-000000000002'
                 from networking.meetings where id = :'bk'),
  'the meeting is scheduled, marked as booked by the organizer, has no request and records who booked it');
select tests.ok((select location_id = '91000000-0000-4000-8000-000000000001' from networking.meetings where id = :'bk'),
  'a buyer and a seller get the first free table, as when a request is accepted');
select tests.ok((select count(*) from networking.meeting_participants where meeting_id = :'bk' and status = 'scheduled') = 2,
  'both attendees are participants of the meeting');

select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.ok((select count(*) from networking.meetings where id = :'bk') = 1, 'the first attendee sees the meeting');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02
select tests.ok((select count(*) from networking.meetings where id = :'bk') = 1, 'the second attendee sees the meeting');
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03
select tests.ok((select count(*) from networking.meetings where id = :'bk') = 0, 'another attendee does not see it');
reset role;

select tests.ok((select count(*) from networking.audit_log where action = 'meeting.booked_by_organizer' and target_id = :'bk'
                   and actor_id = 'b0000000-0000-4000-8000-000000000002' and event_id = :'ev') = 1,
  'booking writes one audit_log row naming the organizer and the meeting');
select tests.ok((select (after ->> 'slot_id')::uuid = :'f1' and (after ->> 'attendee_a')::uuid = 'c0000000-0000-4000-8000-000000000001'
                 from networking.audit_log where action = 'meeting.booked_by_organizer' and target_id = :'bk'),
  'the audit row says who and when the meeting is');
select tests.ok((select count(*) from networking.outbox where template = 'meeting.booked' and (payload ->> 'meeting_id')::uuid = :'bk'
                   and to_email in (select email from networking.attendees where id in
                     ('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002'))) = 2,
  'both attendees get a meeting.booked e-mail in the outbox');

-- Double-booking: the same people cannot be booked twice in one slot, by anyone.
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws(format($$select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', %L)$$, :'f1'),
  'NW001', 'an attendee who is busy in the slot cannot be booked again (first attendee)');
select tests.throws(format($$select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000002', %L)$$, :'f1'),
  'NW001', 'an attendee who is busy in the slot cannot be booked again (second attendee)');
select tests.ok((select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000004', :'f1')) is not null,
  'two other attendees can still meet in the same slot at another table');
reset role;
select tests.ok((select count(distinct location_id) from networking.meetings where slot_id = :'f1' and status = 'scheduled') = 2,
  'the two meetings in the slot are at different tables');

-- A request accepted later meets the same rule: the slot is taken for the attendee.
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 asks 02 for f1
select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'f1') as req \gset
select tests.login('b0000000-0000-4000-8000-000000000012');
select tests.throws(format($$select networking.accept_meeting_request(%L)$$, :'req'), 'NW001',
  'accepting a request for a slot already taken by an organizer booking fails like any double booking');
rollback;

begin;
-- Cancelling frees the slot for a new booking.
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', :'f1') as bk \gset
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.cancel_meeting(:'bk');
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', :'f1')) is not null,
  'after one of them cancels, the attendee can be booked again');

-- Reserved locations: sponsors get their booth first.
select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000003', :'f2') as sponsor_meeting \gset
select tests.ok((select location_id = '91000000-0000-4000-8000-000000000005' from networking.meetings where id = :'sponsor_meeting'),
  'a sponsor and a buyer meet at the sponsor booth first');
select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', :'f2') as plain_meeting \gset
select tests.ok((select location_id <> '91000000-0000-4000-8000-000000000005' from networking.meetings where id = :'plain_meeting'),
  'two attendees who are not sponsors never get the sponsor booth');

-- Group rules do not apply (two buyers may be introduced by an organizer); blocks do.
select tests.ok((select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000006', :'f3')) is not null,
  'an organizer can book two buyers, a pair the group rules would not let request each other');
reset role;
insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id)
values (:'ev', 'c0000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-000000000008');
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws(format($$select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000008', 'c0000000-0000-4000-8000-000000000007', %L)$$, :'f4'),
  'NW003', 'two attendees where one blocked the other cannot be booked together');
rollback;

begin;
-- No free location, availability blocks, pending requests.
update networking.locations set active = false where event_id = :'ev' and id <> '91000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', :'f1')) is not null,
  'the only active table is used');
select tests.throws(format($$select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000004', %L)$$, :'f1'),
  'NW002', 'no free table in the slot: NW002');
reset role;

insert into networking.availability_blocks (event_id, attendee_id, slot_id) values (:'ev', 'c0000000-0000-4000-8000-000000000008', :'f2');
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws(format($$select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000008', 'c0000000-0000-4000-8000-000000000003', %L)$$, :'f2'),
  'NW001', 'an attendee who marked the slot as unavailable cannot be booked');

-- Pending requests of either attendee in that slot expire.
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 asks 02 for f3
select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'f3') as req \gset
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000003', :'f3');
reset role;
select tests.ok((select status = 'expired' from networking.meeting_requests where id = :'req'),
  'a pending request of one of the booked attendees in that slot expires');
rollback;

-- Who may book, and for whom ------------------------------------------------------------------
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- an attendee
select tests.throws(format($$select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', %L)$$, :'f1'),
  'NW003', 'an attendee cannot book meetings for others');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- organizer of another organization
select tests.throws(format($$select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', %L)$$, :'f1'),
  'NW003', 'an organizer of another organization cannot book in this event');
select tests.throws($$select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'd9100000-0000-4000-8000-0000000000ff')$$,
  'NW003', 'an unknown slot answers like a foreign one');
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin: read-only
select tests.throws(format($$select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', %L)$$, :'f1'),
  'NW003', 'a platform admin is read-only and cannot book');
select tests.login_anon();
select tests.throws(format($$select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', %L)$$, :'f1'),
  '42501', 'anon cannot call the function');
reset role;

select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws(format($$select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', %L)$$, :'f1'),
  'NW003', 'one attendee twice is refused');
select tests.throws(format($$select networking.organizer_book_meeting(null, 'c0000000-0000-4000-8000-000000000001', %L)$$, :'f1'),
  'NW003', 'a missing attendee is refused');
select tests.throws(format($$select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000b', %L)$$, :'f1'),
  'NW003', 'an attendee who has not joined yet is refused');
reset role;
insert into networking.attendees (id, event_id, user_id, email, name, status)
values ('c3000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000021',
        'summit.attendee@example.com', 'Sample Summit Attendee', 'joined');
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws(format($$select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c3000000-0000-4000-8000-0000000000a1', %L)$$, :'f1'),
  'NW003', 'an attendee of another event is refused');
reset role;

-- The event must be open.
update networking.events set status = 'closed' where id = :'ev';
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws(format($$select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', %L)$$, :'f1'),
  'NW006', 'a closed event cannot get new bookings');
reset role;
rollback;

-- Attendees cannot fake or alter an organizer booking ------------------------------------------
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.organizer_book_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', :'f1') as bk \gset
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws(format($$update networking.meetings set booked_by_organizer = false where id = %L$$, :'bk'), '42501',
  'an attendee cannot clear "booked by organizer"');
select tests.throws($$insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b, status, booked_by_organizer)
  values ('e0000000-0000-4000-8000-000000000001', 'd9100000-0000-4000-8000-000000000002', '91000000-0000-4000-8000-000000000001',
          'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'scheduled', true)$$, '42501',
  'an attendee cannot insert a meeting at all');
select networking.cancel_meeting(:'bk');
reset role;
select tests.ok((select status = 'cancelled' and booked_by_organizer from networking.meetings where id = :'bk'),
  'the cancelled meeting is still marked as booked by the organizer');
rollback;

-- Clean up the slots this file created ---------------------------------------------------------
delete from networking.slots where id in (:'f1', :'f2', :'f3', :'f4', :'f5', :'f6', :'p1');
delete from networking.meeting_windows where id in ('d9000000-0000-4000-8000-000000000001', 'd9000000-0000-4000-8000-000000000002');
update networking.events set starts_on = :'orig_starts', ends_on = :'orig_ends' where id = :'ev';
select tests.ok((select count(*) from networking.meeting_windows) = 2, 'the seed windows are the only ones left');
