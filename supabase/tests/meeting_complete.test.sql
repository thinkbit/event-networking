-- NET-06-2 Meeting requests (Complete): cancel_meeting(), propose_new_time() (a new pending request
-- linked to the meeting; accepting it moves the meeting), cancel_meeting_request(), and the
-- meeting.reminder outbox rows written when a request is accepted.
-- Runs after rls_test.sql (which creates the tests.* helpers). Each block is rolled back.
-- Same seed as meeting_requests.test.sql: users b...(10+NN) = attendee NN, 01 and 06 buyers,
-- 02 and 04 sellers, 01 meets 02 at 09:00 and 05 at 09:30 (seed), 04 is blocked at 09:00.
-- Free slots on Dec 10: 11:00, 11:15, 11:30, 11:45 (+08).

\set ON_ERROR_STOP 1
\set QUIET 1

select s.id as slot_1100 from networking.slots s where s.starts_at = '2026-12-10 11:00+08' \gset
select s.id as slot_1115 from networking.slots s where s.starts_at = '2026-12-10 11:15+08' \gset
select s.id as slot_1130 from networking.slots s where s.starts_at = '2026-12-10 11:30+08' \gset
select s.id as slot_0930 from networking.slots s where s.starts_at = '2026-12-10 09:30+08' \gset

-- ==========================================================================================
-- Reminders on accept: queued for BOTH attendees, nothing sent
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'Sample hello') as req \gset
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04
select networking.accept_meeting_request(:'req') as meeting \gset
reset role;
select tests.ok((select count(*) from networking.outbox where template = 'meeting.reminder' and payload ->> 'meeting_id' = :'meeting') = 2,
  'accepting queues one meeting.reminder per attendee');
select tests.ok((select count(*) from networking.outbox where template = 'meeting.reminder' and payload ->> 'meeting_id' = :'meeting'
  and to_email in ('attendee01@example.ph', 'attendee04@example.ph')) = 2,
  'the reminders go to both attendees');
select tests.ok((select bool_and(status = 'queued' and sent_at is null) from networking.outbox where payload ->> 'meeting_id' = :'meeting'),
  'every outbox row stays queued: no real email is sent');
select tests.ok((select payload ->> 'location_name' from networking.outbox where template = 'meeting.reminder' and to_email = 'attendee01@example.ph'
  and payload ->> 'meeting_id' = :'meeting') = 'Table 1', 'the reminder names the table');
select tests.ok((select payload ->> 'with_attendee_id' from networking.outbox where template = 'meeting.reminder' and to_email = 'attendee01@example.ph'
  and payload ->> 'meeting_id' = :'meeting') = 'c0000000-0000-4000-8000-000000000004', 'each reminder names the other attendee');
select tests.ok((select count(*) from networking.outbox where template = 'meeting.accepted' and payload ->> 'meeting_id' = :'meeting') = 1,
  'the sender still gets the meeting.accepted row');
rollback;

-- ==========================================================================================
-- Cancelling a meeting
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as req \gset
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04
select networking.accept_meeting_request(:'req') as meeting \gset
select tests.login('b0000000-0000-4000-8000-000000000016'); -- stranger
select tests.throws($$select networking.cancel_meeting('$$ || :'meeting' || $$')$$, 'NW003', 'a stranger cannot cancel a meeting');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer, not an attendee
select tests.throws($$select networking.cancel_meeting('$$ || :'meeting' || $$')$$, 'NW003', 'cancel_meeting is for the two attendees (NW003 for others)');
select tests.throws($$select networking.cancel_meeting('00000000-0000-4000-8000-000000000000')$$, 'NW005', 'an unknown meeting is NW005');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 cancels
select networking.cancel_meeting(:'meeting');
select tests.ok((select status from networking.meetings where id = :'meeting') = 'cancelled', 'the attendee cancels the scheduled meeting');
select tests.throws($$select networking.cancel_meeting('$$ || :'meeting' || $$')$$, 'NW004', 'cancelling twice is NW004');
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04 sees it as cancelled
select tests.ok((select status from networking.meetings where id = :'meeting') = 'cancelled', 'the other attendee sees the meeting as cancelled');
select tests.throws($$select networking.cancel_meeting('$$ || :'meeting' || $$')$$, 'NW004', 'the other attendee cannot cancel it again (NW004)');
-- Slot and table are free again: another pair gets the same slot and the same table.
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 buyer asks 02 seller
select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'slot_1100', 'x') as req2 \gset
select tests.login('b0000000-0000-4000-8000-000000000012');
select networking.accept_meeting_request(:'req2') as meeting2 \gset
select tests.ok((select l.name from networking.meetings m join networking.locations l on l.id = m.location_id where m.id = :'meeting2') = 'Table 1',
  'the cancelled meeting''s table is free again');
-- ... and both attendees can book that slot again.
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03 buyer asks 04 for the slot 04 just freed
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as req3 \gset
select tests.login('b0000000-0000-4000-8000-000000000014');
select tests.ok(networking.accept_meeting_request(:'req3') is not null, 'the cancelled attendee''s slot is free again');
reset role;
select tests.ok((select count(*) from networking.outbox where template = 'meeting.cancelled' and payload ->> 'meeting_id' = :'meeting'
  and to_email = 'attendee04@example.ph' and status = 'queued') = 1, 'the other attendee is queued a meeting.cancelled row');
select tests.ok((select count(*) from networking.audit_log where action = 'meeting.cancelled' and target_id = :'meeting') = 1, 'cancelling is audited');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- either attendee: the receiver cancels
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as req \gset
select tests.login('b0000000-0000-4000-8000-000000000014');
select networking.accept_meeting_request(:'req') as meeting \gset
select networking.cancel_meeting(:'meeting');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select status from networking.meetings where id = :'meeting') = 'cancelled', 'the receiver can cancel too; the sender sees it cancelled');
rollback;

begin;
select tests.login_anon();
select tests.throws($$select networking.cancel_meeting('00000000-0000-4000-8000-000000000000')$$, '42501', 'anon cannot call cancel_meeting');
select tests.throws($$select networking.propose_new_time('00000000-0000-4000-8000-000000000000', '00000000-0000-4000-8000-000000000000')$$, '42501', 'anon cannot call propose_new_time');
select tests.throws($$select networking.cancel_meeting_request('00000000-0000-4000-8000-000000000000')$$, '42501', 'anon cannot call cancel_meeting_request');
rollback;

-- ==========================================================================================
-- Proposing a new time, accepting it moves the meeting
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as req \gset
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04
select networking.accept_meeting_request(:'req') as meeting \gset
select networking.propose_new_time(:'meeting', :'slot_1130', 'Sample: can we meet later?') as prop \gset
select tests.ok((select status from networking.meeting_requests where id = :'prop') = 'pending', 'a proposal is a new pending request');
select tests.ok((select reschedules_meeting_id from networking.meeting_requests where id = :'prop') = :'meeting', 'the proposal is linked to the meeting');
select tests.ok((select (from_attendee_id, to_attendee_id) = ('c0000000-0000-4000-8000-000000000004'::uuid, 'c0000000-0000-4000-8000-000000000001'::uuid)
  from networking.meeting_requests where id = :'prop'), 'the proposer is the sender, the other attendee the receiver');
select tests.ok((select slot_id from networking.meeting_requests where id = :'prop') = :'slot_1130', 'the proposal asks for the new slot');
select tests.ok((select status from networking.meetings where id = :'meeting') = 'scheduled' and (select slot_id from networking.meetings where id = :'meeting') = :'slot_1100',
  'the meeting does not move until the other attendee accepts');
select tests.throws($$select networking.accept_meeting_request('$$ || :'prop' || $$')$$, 'NW003', 'the proposer cannot accept their own proposal');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 sees the proposal pending
select tests.ok((select count(*) from networking.meeting_requests where id = :'prop' and status = 'pending') = 1, 'the proposal is pending for the other attendee too');
select tests.ok(networking.accept_meeting_request(:'prop') = :'meeting', 'accepting the proposal returns the same meeting');
select tests.ok((select slot_id from networking.meetings where id = :'meeting') = :'slot_1130', 'accepting moves the meeting to the new slot');
select tests.ok((select status from networking.meetings where id = :'meeting') = 'scheduled', 'the moved meeting is still scheduled');
select tests.ok((select l.name from networking.meetings m join networking.locations l on l.id = m.location_id where m.id = :'meeting') = 'Table 1',
  'the meeting keeps its table when it is free in the new slot');
select tests.ok((select count(*) from networking.meetings where request_id = :'req' or id = :'meeting') = 1, 'no second meeting is created');
select tests.ok((select status from networking.meeting_requests where id = :'prop') = 'accepted', 'the proposal is accepted');
select tests.ok((select count(*) from networking.meeting_participants where meeting_id = :'meeting' and slot_id = :'slot_1130' and status = 'scheduled') = 1,
  'the participant row follows the meeting to the new slot (own row visible)');
-- The old slot and table are free again.
select tests.login('b0000000-0000-4000-8000-000000000016');
select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'slot_1100', 'x') as req2 \gset
select tests.login('b0000000-0000-4000-8000-000000000012');
select networking.accept_meeting_request(:'req2') as meeting2 \gset
select tests.ok((select l.name from networking.meetings m join networking.locations l on l.id = m.location_id where m.id = :'meeting2') = 'Table 1',
  'the old slot and table are free for someone else');
reset role;
select tests.ok((select count(*) from networking.outbox where template = 'meeting.reminder' and payload ->> 'meeting_id' = :'meeting' and payload ->> 'rescheduled' = 'true') = 2,
  'accepting a proposal queues a reminder for both attendees too');
select tests.ok((select count(*) from networking.outbox where template = 'meeting.rescheduled' and to_email = 'attendee04@example.ph') = 1,
  'the proposer is queued a meeting.rescheduled row');
rollback;

-- The meeting moves to a different table when its own is taken in the new slot.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as req \gset
select tests.login('b0000000-0000-4000-8000-000000000014');
select networking.accept_meeting_request(:'req') as meeting \gset
-- Table 1 is taken at 11:30 by another pair.
select tests.login('b0000000-0000-4000-8000-000000000016');
select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'slot_1130', 'x') as other \gset
select tests.login('b0000000-0000-4000-8000-000000000012');
select networking.accept_meeting_request(:'other');
select tests.login('b0000000-0000-4000-8000-000000000014');
select networking.propose_new_time(:'meeting', :'slot_1130', null) as prop \gset
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.accept_meeting_request(:'prop');
select tests.ok((select l.name from networking.meetings m join networking.locations l on l.id = m.location_id where m.id = :'meeting') = 'Table 2',
  'a moved meeting gets another free table when its own is taken');
rollback;

-- Proposal rules
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as req \gset
select tests.login('b0000000-0000-4000-8000-000000000014');
select networking.accept_meeting_request(:'req') as meeting \gset
select tests.throws($$select networking.propose_new_time('$$ || :'meeting' || $$', '$$ || :'slot_1100' || $$')$$, '22023', 'the new time must differ from the current one');
select tests.throws($$select networking.propose_new_time('$$ || :'meeting' || $$', '$$ || :'slot_1130' || $$', '$$ || repeat('x', 301) || $$')$$,
  '22023', 'a proposal message over 300 characters is rejected');
select tests.throws($$select networking.propose_new_time('$$ || :'meeting' || $$', '00000000-0000-4000-8000-000000000000')$$, 'NW005', 'an unknown slot is NW005');
select tests.throws($$select networking.propose_new_time('00000000-0000-4000-8000-000000000000', '$$ || :'slot_1130' || $$')$$, 'NW005', 'an unknown meeting is NW005');
select tests.login('b0000000-0000-4000-8000-000000000016');
select tests.throws($$select networking.propose_new_time('$$ || :'meeting' || $$', '$$ || :'slot_1130' || $$')$$, 'NW003', 'a stranger cannot propose a new time');
select tests.login('b0000000-0000-4000-8000-000000000014');
select networking.propose_new_time(:'meeting', :'slot_1130', 'first') as first \gset
select networking.propose_new_time(:'meeting', :'slot_1130', 'again') as again \gset
select tests.ok((select status from networking.meeting_requests where id = :'first') = 'cancelled' and (select status from networking.meeting_requests where id = :'again') = 'pending',
  'sending the same proposal again replaces the earlier one (never two pending)');
select networking.propose_new_time(:'meeting', :'slot_1115', 'second') as second \gset
select tests.ok((select status from networking.meeting_requests where id = :'first') = 'cancelled', 'a newer proposal replaces the same person''s older pending one');
select tests.ok((select status from networking.meeting_requests where id = :'second') = 'pending', 'the newer proposal is pending');
-- The other attendee can counter-propose; accepting one cancels the other.
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.propose_new_time(:'meeting', :'slot_0930', 'counter') as counter \gset
select networking.accept_meeting_request(:'second');
select tests.ok((select slot_id from networking.meetings where id = :'meeting') = :'slot_1115', 'accepting the proposal moves the meeting');
select tests.ok((select status from networking.meeting_requests where id = :'counter') = 'cancelled', 'other proposals for the same meeting are cancelled when one is accepted');
select tests.throws($$select networking.accept_meeting_request('$$ || :'counter' || $$')$$, 'NW003', 'the counter-proposal can no longer be accepted (NW003 for its sender, it is not theirs to accept)');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as req \gset
select tests.login('b0000000-0000-4000-8000-000000000014');
select networking.accept_meeting_request(:'req') as meeting \gset
reset role;
update networking.events set status = 'closed' where id = 'e0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000014');
select tests.throws($$select networking.propose_new_time('$$ || :'meeting' || $$', '$$ || :'slot_1130' || $$')$$, 'NW006', 'proposals need an open event');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as req \gset
select tests.login('b0000000-0000-4000-8000-000000000014');
select networking.accept_meeting_request(:'req') as meeting \gset
insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001');
select tests.throws($$select networking.propose_new_time('$$ || :'meeting' || $$', '$$ || :'slot_1130' || $$')$$, 'NW003', 'a blocked pair cannot propose a new time');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000003');
select networking.save_meeting_window('e0000000-0000-4000-8000-000000000002', null, '2027-03-04', '09:00', '10:00', 15) as w2 \gset
reset role;
select s.id as slot_event2 from networking.slots s where s.window_id = :'w2' order by s.starts_at limit 1 \gset
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as req \gset
select tests.login('b0000000-0000-4000-8000-000000000014');
select networking.accept_meeting_request(:'req') as meeting \gset
select tests.throws($$select networking.propose_new_time('$$ || :'meeting' || $$', '$$ || :'slot_event2' || $$')$$, 'NW003', 'a slot of another event is NW003');
rollback;

-- Accepting a proposal re-checks everything: busy (NW001), no table (NW002), cancelled meeting (NW004).
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as req \gset
select tests.login('b0000000-0000-4000-8000-000000000014');
select networking.accept_meeting_request(:'req') as meeting \gset
-- 01 meets the sponsor at 09:30 (seed), so 09:30 is busy for 01.
select networking.propose_new_time(:'meeting', :'slot_0930', 'x') as busy_prop \gset
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select networking.accept_meeting_request('$$ || :'busy_prop' || $$')$$, 'NW001', 'accepting a proposal for a slot where either person is busy fails with NW001');
select tests.ok((select slot_id from networking.meetings where id = :'meeting') = :'slot_1100', 'a failed accept leaves the meeting where it was');
select tests.login('b0000000-0000-4000-8000-000000000014');
select networking.propose_new_time(:'meeting', :'slot_1130', 'x') as full_prop \gset
select tests.login('b0000000-0000-4000-8000-000000000001');
update networking.locations set active = false where event_id = 'e0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select networking.accept_meeting_request('$$ || :'full_prop' || $$')$$, 'NW002', 'accepting a proposal with no free table fails with NW002');
select tests.login('b0000000-0000-4000-8000-000000000014');
select networking.cancel_meeting(:'meeting');
select tests.ok((select status from networking.meeting_requests where id = :'full_prop') = 'cancelled', 'cancelling the meeting cancels its pending proposals');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select networking.accept_meeting_request('$$ || :'full_prop' || $$')$$, 'NW004', 'a proposal for a cancelled meeting cannot be accepted');
select tests.throws($$select networking.propose_new_time('$$ || :'meeting' || $$', '$$ || :'slot_1115' || $$')$$, 'NW004', 'nobody can propose a new time for a cancelled meeting');
rollback;

-- A forged link cannot move someone else's meeting.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as req \gset
select tests.login('b0000000-0000-4000-8000-000000000014');
select networking.accept_meeting_request(:'req') as meeting \gset
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03 buyer
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id, reschedules_meeting_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000002',
  '$$ || :'slot_1130' || $$', '$$ || :'meeting' || $$')$$, '42501', 'a client cannot insert a request with a reschedule link');
select networking.request_meeting('c0000000-0000-4000-8000-000000000002', :'slot_1130', 'x') as plain \gset
select tests.throws($$update networking.meeting_requests set reschedules_meeting_id = '$$ || :'meeting' || $$' where id = '$$ || :'plain' || $$'$$,
  '42501', 'a client cannot add the link to an existing request');
-- Even a forged row (superuser insert) cannot move a meeting of two other people.
reset role;
insert into networking.meeting_requests (id, event_id, from_attendee_id, to_attendee_id, slot_id, reschedules_meeting_id)
values ('93000000-0000-4000-8000-0000000000f1', 'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003',
        'c0000000-0000-4000-8000-000000000002', :'slot_1115', :'meeting');
select tests.login('b0000000-0000-4000-8000-000000000012');
select tests.throws($$select networking.accept_meeting_request('93000000-0000-4000-8000-0000000000f1')$$, 'NW003',
  'a request that is linked to a meeting of two other people cannot move it');
rollback;

-- ==========================================================================================
-- Withdrawing a request
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'x') as req \gset
select tests.login('b0000000-0000-4000-8000-000000000014');
select tests.throws($$select networking.cancel_meeting_request('$$ || :'req' || $$')$$, 'NW003', 'the receiver cannot withdraw a request (they decline it)');
select tests.login('b0000000-0000-4000-8000-000000000016');
select tests.throws($$select networking.cancel_meeting_request('$$ || :'req' || $$')$$, 'NW003', 'a stranger cannot withdraw a request');
select tests.throws($$select networking.cancel_meeting_request('00000000-0000-4000-8000-000000000000')$$, 'NW005', 'an unknown request is NW005');
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.cancel_meeting_request(:'req');
select tests.ok((select status from networking.meeting_requests where id = :'req') = 'cancelled', 'the sender withdraws a pending request');
select tests.throws($$select networking.cancel_meeting_request('$$ || :'req' || $$')$$, 'NW004', 'withdrawing twice is NW004');
select tests.login('b0000000-0000-4000-8000-000000000014');
select tests.throws($$select networking.accept_meeting_request('$$ || :'req' || $$')$$, 'NW004', 'a withdrawn request cannot be accepted');
select tests.ok((select status from networking.meeting_requests where id = :'req') = 'cancelled', 'the receiver sees it as cancelled');
rollback;
