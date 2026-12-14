-- NET-06-1 Meeting requests (Core): request_meeting(), decline_meeting_request(),
-- accept_meeting_request() (NW001-NW004, NW006) and the 300-character message limit.
-- Runs after rls_test.sql (which creates the tests.* helpers). Each block is rolled back.
-- The two-session race (exactly one meeting) is in supabase/tests/concurrency.sh.
--
-- Seed (supabase/seed.sql), event 1 = e...01 (open, Asia/Manila), users b...(10+NN) = attendee NN:
--   01 buyer, 02 seller, 03 buyer, 04 seller (blocked at 09:00), 05 sponsor, 06 buyer (blocked 05),
--   09 buyer, hidden. Rules: buyer<->seller, buyer<->sponsor, buyer<->speaker, seller<->speaker.
--   01 and 02 meet at 09:00, 05 and 01 at 09:30 (seeded through accept_meeting_request()).
--   Free slots on Dec 10: 11:00, 11:15, 11:30, 11:45 (+08).

\set ON_ERROR_STOP 1
\set QUIET 1

select s.id as slot_1100 from networking.slots s where s.starts_at = '2026-12-10 11:00+08' \gset
select s.id as slot_1115 from networking.slots s where s.starts_at = '2026-12-10 11:15+08' \gset
select s.id as slot_1130 from networking.slots s where s.starts_at = '2026-12-10 11:30+08' \gset
select s.id as slot_0900 from networking.slots s where s.starts_at = '2026-12-10 09:00+08' \gset

-- ==========================================================================================
-- Sending a request
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 buyer
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', '  Sample hello  ') as req \gset
select tests.ok(:'req' is not null, 'an attendee requests a meeting with another attendee for a free slot');
select tests.ok((select status from networking.meeting_requests where id = :'req') = 'pending', 'the new request is pending');
select tests.ok((select message from networking.meeting_requests where id = :'req') = 'Sample hello', 'the message is trimmed');
select tests.ok((select from_attendee_id from networking.meeting_requests where id = :'req') = 'c0000000-0000-4000-8000-000000000001',
  'the sender is the caller''s own attendee row, never a posted id');
select tests.ok((select count(*) from networking.meeting_requests where id = :'req' and status = 'pending') = 1, 'pending for the sender');
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04 seller (receiver)
select tests.ok((select count(*) from networking.meeting_requests where id = :'req' and status = 'pending') = 1, 'pending for the receiver');
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06, a stranger to this request
select tests.ok((select count(*) from networking.meeting_requests where id = :'req') = 0, 'other attendees cannot see the request');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok(networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', null) is not null,
  'a request without a message is fine');
select tests.ok((select message from networking.meeting_requests where to_attendee_id = 'c0000000-0000-4000-8000-000000000004'
  and from_attendee_id = 'c0000000-0000-4000-8000-000000000001' and slot_id = :'slot_1100') is null, 'no message is stored as null');
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000004', '$$ || :'slot_1100' || $$', 'again')$$,
  '23505', 'the same pending request cannot be sent twice');
select tests.ok(networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1115', repeat('x', 300)) is not null,
  'a 300-character message is accepted');
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000004', '$$ || :'slot_1130' || $$', '$$ || repeat('x', 301) || $$')$$,
  '22023', 'a 301-character message is rejected by request_meeting()');
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id, message)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004',
  '$$ || :'slot_1130' || $$', '$$ || repeat('x', 301) || $$')$$,
  '23514', 'a direct insert with a 301-character message hits the table check');
rollback;

-- NW003: group without a rule, blocked pairs, yourself, other events. NW005/NW006 for slot and event.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 buyer
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000003', '$$ || :'slot_1100' || $$', 'x')$$,
  'NW003', 'buyer -> buyer has no group rule (NW003)');
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000001', '$$ || :'slot_1100' || $$', 'x')$$,
  'NW003', 'cannot request a meeting with yourself (NW003)');
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000009', '$$ || :'slot_1100' || $$', 'x')$$,
  'NW003', 'a hidden attendee cannot be requested (NW003)');
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000021', '$$ || :'slot_1100' || $$', 'x')$$,
  'NW003', 'an attendee of another event cannot be requested (NW003)');
select tests.throws($$select networking.request_meeting('00000000-0000-4000-8000-000000000000', '$$ || :'slot_1100' || $$', 'x')$$,
  'NW003', 'an unknown attendee is NW003');
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000000', 'x')$$,
  'NW005', 'an unknown slot is NW005');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 buyer, blocked 05 (sponsor)
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000005', '$$ || :'slot_1100' || $$', 'x')$$,
  'NW003', 'the blocker cannot request the blocked person (NW003)');
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05 sponsor, blocked by 06
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000006', '$$ || :'slot_1100' || $$', 'x')$$,
  'NW003', 'the blocked person cannot request the blocker (NW003)');
rollback;

-- A slot of another event: the caller has not joined that event.
begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select networking.save_meeting_window('e0000000-0000-4000-8000-000000000002', null, '2027-03-04', '09:00', '10:00', 15) as w2 \gset
reset role;
select s.id as slot_event2 from networking.slots s where s.window_id = :'w2' order by s.starts_at limit 1 \gset
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000004', '$$ || :'slot_event2' || $$', 'x')$$,
  'NW003', 'a slot of another event is NW003 for someone who did not join it');
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000021', '$$ || :'slot_event2' || $$', 'x')$$,
  'NW003', 'a slot and recipient of another event are NW003');
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', '$$ || :'slot_event2' || $$')$$,
  '23503', 'a direct insert with a slot of another event hits the composite foreign key');
rollback;

begin;
update networking.events set status = 'closed' where id = 'e0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000004', '$$ || :'slot_1100' || $$', 'x')$$,
  'NW006', 'requests need an open event (NW006)');
rollback;

begin;
select tests.login_anon();
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000004', '$$ || :'slot_1100' || $$', 'x')$$,
  '42501', 'anon cannot call request_meeting');
select tests.throws($$select networking.decline_meeting_request('92000000-0000-4000-8000-000000000002')$$,
  '42501', 'anon cannot call decline_meeting_request');
rollback;

-- ==========================================================================================
-- Declining
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'Sample hello') as req \gset
select tests.throws($$select networking.decline_meeting_request('$$ || :'req' || $$')$$,
  'NW003', 'the sender cannot decline their own request');
select tests.login('b0000000-0000-4000-8000-000000000016'); -- stranger
select tests.throws($$select networking.decline_meeting_request('$$ || :'req' || $$')$$,
  'NW003', 'a stranger cannot decline a request');
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04 receiver
select tests.throws($$select networking.decline_meeting_request('00000000-0000-4000-8000-000000000000')$$,
  'NW005', 'declining an unknown request is NW005');
select networking.decline_meeting_request(:'req');
select tests.ok((select status from networking.meeting_requests where id = :'req') = 'declined', 'the receiver declines and the request shows as declined');
select tests.ok((select responded_at from networking.meeting_requests where id = :'req') is not null, 'declining stamps responded_at');
select tests.throws($$select networking.decline_meeting_request('$$ || :'req' || $$')$$,
  'NW004', 'declining an already declined request raises NW004');
select tests.throws($$select networking.accept_meeting_request('$$ || :'req' || $$')$$,
  'NW004', 'accepting a declined request raises NW004');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select status from networking.meeting_requests where id = :'req') = 'declined', 'the sender sees it as declined');
select tests.ok((select count(*) from networking.meetings where request_id = :'req') = 0, 'declining creates no meeting');
-- A declined request frees the pair to ask again for the same slot.
select tests.ok(networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'Sample second try') is not null,
  'after a decline the same slot can be requested again');
rollback;

-- ==========================================================================================
-- Accepting
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'Sample hello') as req \gset
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 seller asks 04? not allowed (seller -> seller)
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000004', '$$ || :'slot_1100' || $$', 'x')$$,
  'NW003', 'seller -> seller has no group rule');
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03 buyer asks 04 for the same slot
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'Sample other') as other \gset
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select networking.accept_meeting_request('$$ || :'req' || $$')$$,
  'NW003', 'the sender cannot accept');
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04 accepts
select networking.accept_meeting_request(:'req') as meeting \gset
select tests.ok(:'meeting' is not null, 'the receiver accepts');
select tests.ok((select status from networking.meetings where id = :'meeting') = 'scheduled', 'accepting creates a scheduled meeting');
select tests.ok((select location_id from networking.meetings where id = :'meeting') is not null,
  'the meeting got an automatically assigned location');
select tests.ok((select l.name from networking.meetings m join networking.locations l on l.id = m.location_id where m.id = :'meeting') = 'Table 1',
  'the first free unreserved table is assigned');
select tests.ok((select status from networking.meeting_requests where id = :'req') = 'accepted', 'the request is accepted');
select tests.ok((select status from networking.meeting_requests where id = :'other') = 'expired',
  'another pending request for the same receiver and slot expires');
select tests.throws($$select networking.accept_meeting_request('$$ || :'other' || $$')$$,
  'NW004', 'the expired request can no longer be accepted (NW004)');
select tests.throws($$select networking.accept_meeting_request('$$ || :'req' || $$')$$,
  'NW004', 'accepting twice raises NW004');
select tests.throws($$select networking.decline_meeting_request('$$ || :'req' || $$')$$,
  'NW004', 'declining an accepted request raises NW004');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.meetings where id = :'meeting') = 1, 'the sender sees the meeting too');
-- The same slot again (location is taken by the first meeting): the next meeting gets the next table.
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 buyer asks 02 seller for 11:00
select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'slot_1100', 'Sample next') as req2 \gset
select tests.login('b0000000-0000-4000-8000-000000000012');
select networking.accept_meeting_request(:'req2') as meeting2 \gset
select tests.ok((select l.name from networking.meetings m join networking.locations l on l.id = m.location_id where m.id = :'meeting2') = 'Table 2',
  'a second meeting in the same slot gets the next free table');
rollback;

-- NW001: a meeting or a blocked slot on either side.
-- NET-05-2: a slot the receiver blocked cannot even be requested (NW001, without saying why).
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 buyer
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000004', '$$ || :'slot_0900' || $$', 'x')$$,
  'NW001', 'a request for a slot the receiver blocked fails with NW001'); -- 04 is blocked at 09:00 (seed)
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 buyer
select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'slot_0900', 'x') as r_busy \gset
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 already meets 01 at 09:00 (seed)
select tests.throws($$select networking.accept_meeting_request('$$ || :'r_busy' || $$')$$,
  'NW001', 'accept fails with NW001 when the receiver already has a meeting in the slot');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000014');
delete from networking.availability_blocks where attendee_id = 'c0000000-0000-4000-8000-000000000004';
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 buyer meets 02 at 09:00 and 05 at 09:30 (seed)
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_0900', 'x') as r_sender_busy \gset
select tests.login('b0000000-0000-4000-8000-000000000014');
select tests.throws($$select networking.accept_meeting_request('$$ || :'r_sender_busy' || $$')$$,
  'NW001', 'accept fails with NW001 when the sender already has a meeting in the slot');
rollback;

-- NW002: no free location.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as r_full \gset
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer takes every table out of use
update networking.locations set active = false where event_id = 'e0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000014');
select tests.throws($$select networking.accept_meeting_request('$$ || :'r_full' || $$')$$,
  'NW002', 'accept fails with NW002 when no location is free');
select tests.ok((select status from networking.meeting_requests where id = :'r_full') = 'pending',
  'a failed accept leaves the request pending');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as r_booked \gset
select tests.login('b0000000-0000-4000-8000-000000000001');
-- Book four tables with other pairs through the organizer's direct insert: only Sponsor Booth A stays,
-- and it is reserved for sponsors, which 01 and 04 are not.
reset role;
insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
select 'e0000000-0000-4000-8000-000000000001', :'slot_1100', l.id, a.a, a.b
from (select l2.id, row_number() over (order by l2.sort_order) rn from networking.locations l2
      where l2.event_id = 'e0000000-0000-4000-8000-000000000001' and l2.reserved_group_id is null) l
join (values (1, 'c0000000-0000-4000-8000-000000000003'::uuid, 'c0000000-0000-4000-8000-000000000012'::uuid),
             (2, 'c0000000-0000-4000-8000-000000000006'::uuid, 'c0000000-0000-4000-8000-000000000007'::uuid),
             (3, 'c0000000-0000-4000-8000-000000000008'::uuid, 'c0000000-0000-4000-8000-000000000009'::uuid),
             (4, 'c0000000-0000-4000-8000-000000000010'::uuid, 'c0000000-0000-4000-8000-000000000011'::uuid)) as a (rn, a, b)
  on a.rn = l.rn;
select tests.login('b0000000-0000-4000-8000-000000000014');
select tests.throws($$select networking.accept_meeting_request('$$ || :'r_booked' || $$')$$,
  'NW002', 'accept fails with NW002 when every eligible table already holds a meeting');
rollback;

-- Blocks and rules are checked again at accept time.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as r_late \gset
select tests.login('b0000000-0000-4000-8000-000000000014');
insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001');
select tests.throws($$select networking.accept_meeting_request('$$ || :'r_late' || $$')$$,
  'NW003', 'a block placed after the request makes accepting fail with NW003');
rollback;

-- Nobody else may accept: the RPC checks the caller.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as r_other \gset
select tests.login('b0000000-0000-4000-8000-000000000016');
select tests.throws($$select networking.accept_meeting_request('$$ || :'r_other' || $$')$$,
  'NW003', 'a stranger cannot accept a request');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizers cannot accept on behalf of attendees
select tests.throws($$select networking.accept_meeting_request('$$ || :'r_other' || $$')$$,
  'NW003', 'an organizer cannot accept on behalf of the receiver');
rollback;

-- Double-booking is also a database constraint, not only a check in the RPC.
begin;
reset role;
insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
values ('e0000000-0000-4000-8000-000000000001', :'slot_1100', '91000000-0000-4000-8000-000000000001',
        'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004');
select tests.throws($$insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
  values ('e0000000-0000-4000-8000-000000000001', '$$ || :'slot_1100' || $$', '91000000-0000-4000-8000-000000000002',
          'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000004')$$,
  '23505', 'an attendee cannot hold two scheduled meetings in one slot');
select tests.throws($$insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
  values ('e0000000-0000-4000-8000-000000000001', '$$ || :'slot_1100' || $$', '91000000-0000-4000-8000-000000000001',
          'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000002')$$,
  '23505', 'a location cannot hold two scheduled meetings in one slot');
rollback;
