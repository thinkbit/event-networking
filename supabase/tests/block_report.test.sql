-- NET-02-5: blocking and reporting. Runs after rls_test.sql and uses its tests.* helpers.
--   users  b...01 organizer of event 1 (org 1), b...03 owner of org 2, b...04 platform admin,
--          b...11.. = Sample Attendee 01.. (attendee ids c...01..)
--   01 buyer, 02 seller (accepted meeting with 01, messages, a contact), 04 seller, 05 buyer-ish sponsor
--   Seed: 06 blocked 05 and reported 05 for spam (open report).

\set ON_ERROR_STOP 1
\set QUIET 1

-- ------------------------------------------------------------------------------------------
-- Blocking works in both directions
-- ------------------------------------------------------------------------------------------
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 buyer
select tests.ok(networking.can_request_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004'),
  'sanity: 01 may request a meeting with 04 before any block');
select tests.ok(exists (select 1 from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000004'),
  'sanity: 04 is in 01''s directory before the block');
insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004');
select tests.ok(not exists (select 1 from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000004'),
  'blocker no longer sees the blocked attendee in the directory');
select tests.ok(not networking.can_request_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004'),
  'blocker cannot request a meeting with the blocked attendee');
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04 seller, the blocked one
select tests.ok(not exists (select 1 from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000001'),
  'blocked attendee no longer sees the blocker in the directory');
select tests.ok(not networking.can_request_meeting('c0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001'),
  'blocked attendee cannot request a meeting with the blocker');
select tests.ok((select count(*) from networking.attendee_blocks) = 0, 'the blocked attendee cannot see that a block exists');
select tests.ok(not exists (select 1 from networking.attendee_tags where attendee_id = 'c0000000-0000-4000-8000-000000000001'),
  'the blocker''s tags are hidden from the blocked attendee');
rollback;

-- A block also stops messaging, even when there is an accepted meeting (01 and 02 have one).
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok(networking.can_message('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002'),
  'sanity: 01 may message 02 (accepted meeting)');
insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002');
select tests.ok(not networking.can_message('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002'),
  'the blocker cannot message the blocked attendee');
select tests.throws($$insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'Sample')$$,
  '42501', 'a message across a block (blocker to blocked) is rejected');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02, blocked
select tests.ok(not networking.can_message('c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001'),
  'the blocked attendee cannot message the blocker');
select tests.throws($$insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'Sample')$$,
  '42501', 'a message across a block (blocked to blocker) is rejected');
select tests.ok(not exists (select 1 from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000001'),
  'an accepted meeting does not keep the blocker visible');
rollback;

-- Only the blocker creates or removes a block; no blocking yourself or someone in another event.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000004')$$,
  '42501', 'an attendee cannot block on behalf of someone else');
select tests.throws($$insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001')$$,
  '23514', 'an attendee cannot block themself');
rollback;

-- ------------------------------------------------------------------------------------------
-- The Blocked list and unblocking
-- ------------------------------------------------------------------------------------------
begin;
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 blocked 05 in the seed
select tests.ok((select count(*) from networking.my_blocked_attendees('e0000000-0000-4000-8000-000000000001')) = 1,
  'my_blocked_attendees returns the caller''s one block');
select tests.ok((select count(*) from networking.my_blocked_attendees('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000005' and name = 'Sample Attendee 05') = 1,
  'the Blocked list shows who is blocked, by name');
select tests.ok(not exists (select 1 from jsonb_object_keys(to_jsonb((select b from networking.my_blocked_attendees('e0000000-0000-4000-8000-000000000001') b limit 1))) k
    where k in ('email', 'badge_code', 'user_id')),
  'the Blocked list never returns email, badge code or user id');
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05 was blocked, blocked nobody
select tests.ok((select count(*) from networking.my_blocked_attendees('e0000000-0000-4000-8000-000000000001')) = 0,
  'the blocked attendee''s own Blocked list does not reveal the block');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer, not an attendee
select tests.ok((select count(*) from networking.my_blocked_attendees('e0000000-0000-4000-8000-000000000001')) = 0,
  'someone who is not an attendee of the event gets an empty list');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 is not in event 2
select tests.ok((select count(*) from networking.my_blocked_attendees('e0000000-0000-4000-8000-000000000002')) = 0,
  'asking about another event returns nothing');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 unblocks 05
select tests.ok(not exists (select 1 from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000005'),
  'sanity: 05 is hidden from 06 while blocked');
delete from networking.attendee_blocks
 where blocker_attendee_id = 'c0000000-0000-4000-8000-000000000006' and blocked_attendee_id = 'c0000000-0000-4000-8000-000000000005';
select tests.ok(exists (select 1 from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000005'),
  'after unblocking, the person is back in the blocker''s directory');
select tests.ok((select count(*) from networking.my_blocked_attendees('e0000000-0000-4000-8000-000000000001')) = 0,
  'after unblocking, the Blocked list is empty');
select tests.login('b0000000-0000-4000-8000-000000000015');
select tests.ok(exists (select 1 from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000006'),
  'after unblocking, the blocker is back in the other person''s directory');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05 tries to remove 06's block
delete from networking.attendee_blocks
 where blocker_attendee_id = 'c0000000-0000-4000-8000-000000000006' and blocked_attendee_id = 'c0000000-0000-4000-8000-000000000005';
select tests.login('b0000000-0000-4000-8000-000000000016');
select tests.ok((select count(*) from networking.attendee_blocks) = 1, 'a blocked attendee cannot remove the block');
rollback;

-- ------------------------------------------------------------------------------------------
-- Reports: attendees write, only organizers read
-- ------------------------------------------------------------------------------------------
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 reports 03
insert into networking.attendee_reports (event_id, reporter_attendee_id, reported_attendee_id, reason, details)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 'harassment', 'Sample note');
select tests.ok(true, 'an attendee can report another attendee with a reason and a note');
select tests.ok((select count(*) from networking.attendee_reports) = 0, 'the reporter cannot read their own report back');
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03, the reported person
select tests.ok((select count(*) from networking.attendee_reports) = 0, 'the reported attendee cannot read reports about them');
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 reporter of the seeded report
select tests.ok((select count(*) from networking.attendee_reports) = 0, 'an attendee cannot read even the report they made earlier');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- bystander
select tests.ok((select count(*) from networking.attendee_reports) = 0, 'other attendees cannot read reports');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer
select tests.ok((select count(*) from networking.attendee_reports) = 2, 'the organizer of the event sees both reports (seeded + new)');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- other organization
select tests.ok((select count(*) from networking.attendee_reports) = 0, 'an organizer of another organization sees no reports');
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.ok((select count(*) from networking.attendee_reports) = 2, 'the platform admin can read reports (read-only)');
update networking.attendee_reports set status = 'dismissed';
select tests.ok((select count(*) from networking.attendee_reports where status = 'open') = 2, 'the platform admin cannot change reports (no row is writable)');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$insert into networking.attendee_reports (event_id, reporter_attendee_id, reported_attendee_id, reason)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000004', 'spam')$$,
  '42501', 'an attendee cannot file a report as someone else');
select tests.throws($$insert into networking.attendee_reports (event_id, reporter_attendee_id, reported_attendee_id, reason, status)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'spam', 'actioned')$$,
  '42501', 'a new report must start open');
select tests.throws($$insert into networking.attendee_reports (event_id, reporter_attendee_id, reported_attendee_id, reason, organizer_note)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'spam', 'x')$$,
  '42501', 'an attendee cannot write an organizer note');
select tests.throws($$insert into networking.attendee_reports (event_id, reporter_attendee_id, reported_attendee_id, reason)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'not_a_reason')$$,
  '23514', 'an unknown reason is rejected');
select tests.throws($$insert into networking.attendee_reports (event_id, reporter_attendee_id, reported_attendee_id, reason)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'spam')$$,
  '23514', 'an attendee cannot report themself');
insert into networking.attendee_reports (event_id, reporter_attendee_id, reported_attendee_id, reason)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'spam');
select tests.throws($$insert into networking.attendee_reports (event_id, reporter_attendee_id, reported_attendee_id, reason)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'other')$$,
  '23505', 'a second open report of the same person by the same reporter is rejected');
update networking.attendee_reports set status = 'dismissed';
delete from networking.attendee_reports;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from networking.attendee_reports where status = 'open') = 2,
  'an attendee can neither change nor delete a report (both reports are still open)');
rollback;

-- Reporting does not tell the reported person (or anybody) anything.
begin;
select count(*) as outbox_before from networking.outbox \gset
select count(*) as audit_before from networking.audit_log \gset
select tests.login('b0000000-0000-4000-8000-000000000011');
insert into networking.attendee_reports (event_id, reporter_attendee_id, reported_attendee_id, reason)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 'fake_profile');
reset role;
select tests.ok((select count(*) from networking.outbox) = :outbox_before, 'filing a report queues no email');
select tests.ok((select count(*) from networking.audit_log) = :audit_before, 'filing a report writes no audit entry the reported person could trigger');
select tests.ok(not exists (select 1 from networking.messages where recipient_attendee_id = 'c0000000-0000-4000-8000-000000000003' and body ilike '%report%'),
  'the reported attendee gets no message');
rollback;

-- ------------------------------------------------------------------------------------------
-- Organizer review: dismiss, action, remove
-- ------------------------------------------------------------------------------------------
select id as seeded_report from networking.attendee_reports where reporter_attendee_id = 'c0000000-0000-4000-8000-000000000006' limit 1 \gset

begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.review_attendee_report(:'seeded_report', 'dismissed', '  Looks like a one-off sample.  ');
select tests.ok((select status = 'dismissed' and organizer_note = 'Looks like a one-off sample.' and reviewed_by = 'b0000000-0000-4000-8000-000000000001' and reviewed_at is not null
  from networking.attendee_reports where id = :'seeded_report'), 'dismissing stores status, trimmed note, reviewer and time');
select tests.ok((select status from networking.attendees where id = 'c0000000-0000-4000-8000-000000000005') = 'joined',
  'dismissing does not remove the attendee');
select tests.ok((select count(*) from networking.audit_log where target_id = :'seeded_report' and action = 'report.dismissed') = 1,
  'the review is written to the audit log');
select tests.throws(format($$select networking.review_attendee_report(%L, 'actioned')$$, :'seeded_report'),
  'NW013', 'a report that was already reviewed cannot be reviewed again (NW013)');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.review_attendee_report(:'seeded_report', 'actioned', 'Removed for spam.', true);
select tests.ok((select status from networking.attendee_reports where id = :'seeded_report') = 'actioned', 'actioned is stored');
select tests.ok((select status from networking.attendees where id = 'c0000000-0000-4000-8000-000000000005') = 'removed',
  'actioned with removal sets the attendee to removed');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok(not exists (select 1 from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000005'),
  'a removed attendee leaves the directory');
select tests.login('b0000000-0000-4000-8000-000000000015');
select tests.ok(not exists (select 1 from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000001'),
  'a removed attendee cannot browse the directory');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.review_attendee_report(:'seeded_report', 'actioned');
select tests.ok((select status from networking.attendees where id = 'c0000000-0000-4000-8000-000000000005') = 'joined',
  'actioned without the removal option leaves the attendee in the event');
rollback;

-- Who may review, and bad input.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- an attendee
select tests.throws(format($$select networking.review_attendee_report(%L, 'dismissed')$$, :'seeded_report'),
  'NW005', 'an attendee cannot review reports');
select tests.login('b0000000-0000-4000-8000-000000000016'); -- the reporter
select tests.throws(format($$select networking.review_attendee_report(%L, 'dismissed')$$, :'seeded_report'),
  'NW005', 'the reporter cannot review their own report');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- other org's owner
select tests.throws(format($$select networking.review_attendee_report(%L, 'dismissed')$$, :'seeded_report'),
  'NW005', 'an organizer of another organization cannot review it');
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin is read-only
select tests.throws(format($$select networking.review_attendee_report(%L, 'dismissed')$$, :'seeded_report'),
  'NW005', 'the platform admin cannot review (read-only)');
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$select networking.review_attendee_report('00000000-0000-4000-8000-00000000dead', 'dismissed')$$,
  'NW005', 'an unknown report gives NW005');
select tests.throws(format($$select networking.review_attendee_report(%L, 'open')$$, :'seeded_report'),
  '22023', 'the status must be dismissed or actioned');
select tests.throws(format($$select networking.review_attendee_report(%L, 'dismissed', null, true)$$, :'seeded_report'),
  '22023', 'an attendee cannot be removed unless the report is actioned');
select tests.throws(format($$select networking.review_attendee_report(%L, 'dismissed', %L)$$, :'seeded_report', repeat('x', 2001)),
  '22023', 'the organizer note is limited to 2000 characters');
select tests.login_anon();
select tests.throws(format($$select networking.review_attendee_report(%L, 'dismissed')$$, :'seeded_report'),
  '42501', 'anon cannot call review_attendee_report');
select tests.throws($$select * from networking.my_blocked_attendees('e0000000-0000-4000-8000-000000000001')$$,
  '42501', 'anon cannot call my_blocked_attendees');
rollback;

-- Report contents stay as filed.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws(format($$update networking.attendee_reports set reason = 'other', details = 'rewritten' where id = %L$$, :'seeded_report'),
  '42501', 'an organizer cannot rewrite what the reporter filed');
rollback;
