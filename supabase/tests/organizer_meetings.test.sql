-- NET-08-2: organizer meetings table, meeting outcomes and CSV export data. Runs after rls_test.sql
-- (reuses the tests.* helpers) against supabase/seed.sql. Each section is rolled back.
--
-- Seed facts (event 1 = e...01, org 1; Asia/Manila):
--   2 scheduled meetings on Dec 10: attendees 01+02 (request ...001, 09:00) and 05+01 (request ...003, 09:30)
--   groups: 01 Buyer, 02 Seller, 05 Sponsor; 12 attendees in event 1; 2 feedback rows on meeting 1
--   event 2 (org 2) has 2 invited attendees and no meetings
-- Users: b...01 org 1 owner, b...02 org 1 staff, b...03 org 2 owner, b...04 platform admin,
--        b...11 = Sample Attendee 01

\set ON_ERROR_STOP 1
\set QUIET 1

select id as meeting1 from networking.meetings where request_id = '92000000-0000-4000-8000-000000000001' \gset
select id as meeting2 from networking.meetings where request_id = '92000000-0000-4000-8000-000000000003' \gset
select location_id as loc1 from networking.meetings where id = :'meeting1' \gset

-- ==========================================================================================
-- 1. meetings table: filters, pagination, access
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner

select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001')) = 2,
  'no filters: both seeded meetings');
select tests.ok((select min(total_count) = 2 and max(total_count) = 2 from networking.event_meetings('e0000000-0000-4000-8000-000000000001')),
  'total_count is the number of matching meetings');
select tests.ok((select array_agg(meeting_id order by starts_at) from networking.event_meetings('e0000000-0000-4000-8000-000000000001'))
  = array[:'meeting1', :'meeting2']::uuid[], 'ordered by start time (09:00 then 09:30)');
select tests.ok((select attendee_a_name is not null and attendee_b_name is not null and location_name is not null and day = '2026-12-10'
  from networking.event_meetings('e0000000-0000-4000-8000-000000000001') limit 1),
  'rows carry names, location and the event day');

-- day
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_day => '2026-12-10')) = 2,
  'filter by day: Dec 10 has both meetings');
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_day => '2026-12-11')) = 0,
  'filter by day: Dec 11 has none');
-- status
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_status => 'scheduled')) = 2,
  'filter by status: 2 scheduled');
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_status => 'held')) = 0,
  'filter by status: 0 held');
select tests.throws($$select * from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_status => 'done')$$, '22023',
  'an unknown status is rejected');
-- location
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_location => :'loc1')) =
  (select count(*) from networking.meetings where location_id = :'loc1'), 'filter by location matches a direct count');
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_location => '91000000-0000-4000-8000-000000000004')) = 0,
  'filter by a location without meetings: none');
-- attendee group (either attendee of the meeting)
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_group => 'f0000000-0000-4000-8000-000000000001')) = 2,
  'group Buyer (attendee 01 is in both meetings): 2');
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_group => 'f0000000-0000-4000-8000-000000000002')) = 1,
  'group Seller (attendee 02, meeting 1 only): 1');
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_group => 'f0000000-0000-4000-8000-000000000003')) = 1,
  'group Sponsor (attendee 05, meeting 2 only): 1');
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_group => 'f0000000-0000-4000-8000-000000000004')) = 0,
  'group Speaker: none');
select tests.ok((select attendee_a_group is not null or attendee_b_group is not null
  from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_group => 'f0000000-0000-4000-8000-000000000002') limit 1),
  'group names are returned');
-- combined filters
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001',
  p_day => '2026-12-10', p_status => 'scheduled', p_group => 'f0000000-0000-4000-8000-000000000003')) = 1,
  'filters combine with AND');
-- pagination
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_limit => 1)) = 1,
  'limit 1 returns one row');
select tests.ok((select total_count from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_limit => 1)) = 2,
  '... and total_count still says 2');
select tests.ok((select meeting_id from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_limit => 1, p_offset => 1)) = :'meeting2'::uuid,
  'offset 1 returns the second meeting');
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_offset => 10)) = 0,
  'an offset past the end returns no rows');
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_limit => -5, p_offset => -3)) = 1,
  'a bad limit/offset is clamped (limit to 1, offset to 0), not an error');

select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001')) = 2,
  'staff can read the meetings table');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- an attendee of the event
select tests.throws($$select * from networking.event_meetings('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  'an attendee cannot read the organizer meetings table');
rollback;
begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.throws($$select * from networking.event_meetings('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  'another organization cannot read it');
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000002')) = 0,
  'org 2 sees its own event (no meetings)');
rollback;
begin;
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin, not an organizer
select tests.throws($$select * from networking.event_meetings('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  'a platform admin who is not an org member cannot read it');
rollback;
begin;
select tests.login_anon();
select tests.throws($$select * from networking.event_meetings('e0000000-0000-4000-8000-000000000001')$$, '42501', 'anon cannot call event_meetings');
rollback;

-- ==========================================================================================
-- 2. marking meetings held / no-show
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 STAFF may run the event day
select tests.ok(networking.mark_meeting_outcome(:'meeting1', 'held') = 'held', 'staff marks a meeting held');
select tests.ok((select status from networking.meetings where id = :'meeting1') = 'held', 'the meeting is held');
select tests.ok((select status from networking.meeting_participants where meeting_id = :'meeting1' limit 1) = 'held',
  'participants follow the meeting status (trigger)');

select tests.login('b0000000-0000-4000-8000-000000000001'); -- owner reads the dashboard and the audit log
select tests.ok((select row(meetings_booked, meetings_held) from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null) = row(2, 1),
  'the dashboard counts the held meeting (2 booked, 1 held)');
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_status => 'held')) = 1,
  'the meetings table filter finds it');
select tests.ok((select count(*) from networking.audit_log where action = 'meeting.held' and target_id = :'meeting1'
  and actor_id = 'b0000000-0000-4000-8000-000000000002' and before->>'status' = 'scheduled' and after->>'status' = 'held') = 1,
  'an audit row says who marked it (staff), and the old and new status');

select tests.ok(networking.mark_meeting_outcome(:'meeting1', 'held') = 'held', 'marking the same outcome again is a no-op');
select tests.ok((select count(*) from networking.audit_log where target_id = :'meeting1' and action in ('meeting.held', 'meeting.no_show')) = 1,
  '... and writes no second audit row');

select tests.ok(networking.mark_meeting_outcome(:'meeting1', 'no_show') = 'no_show', 'a held meeting can be corrected to no_show');
select tests.ok((select row(meetings_booked, meetings_held) from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null) = row(2, 0),
  'the dashboard follows: no_show still counts as booked, no longer held');
select tests.ok((select count(*) from networking.audit_log where action = 'meeting.no_show' and target_id = :'meeting1') = 1,
  'the correction is logged as meeting.no_show');
select tests.ok(networking.mark_meeting_outcome(:'meeting1', 'held') = 'held', 'and back to held');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$select networking.mark_meeting_outcome('$$ || :'meeting1' || $$', 'scheduled')$$, '22023', 'scheduled is not an outcome');
select tests.throws($$select networking.mark_meeting_outcome('$$ || :'meeting1' || $$', 'cancelled')$$, '22023', 'cancelled is not an outcome');
select tests.throws($$select networking.mark_meeting_outcome('$$ || :'meeting1' || $$', null)$$, '22023', 'a missing outcome is rejected');
select tests.throws($$select networking.mark_meeting_outcome('00000000-0000-4000-8000-000000000999', 'held')$$, 'NW003', 'an unknown meeting is refused like a foreign one');
rollback;

begin;
-- A cancelled meeting cannot be marked.
update networking.meetings set status = 'cancelled' where id = :'meeting2';
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$select networking.mark_meeting_outcome('$$ || :'meeting2' || $$', 'held')$$, 'NW004', 'a cancelled meeting cannot be marked held');
select tests.throws($$select networking.mark_meeting_outcome('$$ || :'meeting2' || $$', 'no_show')$$, 'NW004', 'a cancelled meeting cannot be marked no_show');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- a participant, not an organizer
select tests.throws($$select networking.mark_meeting_outcome('$$ || :'meeting1' || $$', 'held')$$, 'NW003', 'a participant cannot mark the outcome');
rollback;
begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- other organization
select tests.throws($$select networking.mark_meeting_outcome('$$ || :'meeting1' || $$', 'no_show')$$, 'NW003', 'another organization cannot mark it');
rollback;
begin;
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin is read-only
select tests.throws($$select networking.mark_meeting_outcome('$$ || :'meeting1' || $$', 'held')$$, 'NW003', 'a platform admin cannot mark it');
rollback;
begin;
select tests.login_anon();
select tests.throws($$select networking.mark_meeting_outcome('$$ || :'meeting1' || $$', 'held')$$, '42501', 'anon cannot call mark_meeting_outcome');
rollback;

-- ==========================================================================================
-- 3. CSV export rows: contents, privacy, audit log
-- ==========================================================================================
begin;
select count(*) as audit_before from networking.audit_log where action like 'export.%' \gset
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner

select tests.ok((select count(*) from networking.export_attendees('e0000000-0000-4000-8000-000000000001')) = 12,
  'attendees export: the 12 attendees of event 1');
select tests.ok((select bool_and(time_zone = 'Asia/Manila') from networking.export_attendees('e0000000-0000-4000-8000-000000000001')),
  'attendees export carries the event time zone');
select tests.ok((select count(*) from networking.export_attendees('e0000000-0000-4000-8000-000000000001') where email like '%@example.ph') = 12,
  'attendees export: only event 1 people (fake @example.ph emails)');
select tests.ok(not exists (select 1 from networking.export_attendees('e0000000-0000-4000-8000-000000000001') x
  where to_jsonb(x) ?| array['badge_code', 'user_id', 'bio', 'links']),
  'attendees export has no badge codes, user ids, bios or links');

select tests.ok((select count(*) from networking.export_meetings('e0000000-0000-4000-8000-000000000001')) = 2,
  'meetings export: the 2 meetings of event 1');
select tests.ok((select bool_and(time_zone = 'Asia/Manila' and source = 'request' and day = '2026-12-10')
  from networking.export_meetings('e0000000-0000-4000-8000-000000000001')),
  'meetings export: time zone, source and day');

-- NET-07-5: the feedback export is aggregates only (one row per day): no rater, no note, no split.
select tests.ok((select count(*) from networking.export_feedback('e0000000-0000-4000-8000-000000000001')) = 1,
  'feedback export: one row, for the one day with meetings (10 Dec 2026)');
select tests.ok((select bool_and(day = '2026-12-10' and time_zone = 'Asia/Manila' and ratings = 2)
  from networking.export_feedback('e0000000-0000-4000-8000-000000000001')),
  'feedback export: day, time zone and the number of ratings (the 2 seeded rows)');
select tests.ok((select array(select k from jsonb_object_keys(to_jsonb(x)) k order by k)
                 from networking.export_feedback('e0000000-0000-4000-8000-000000000001') x limit 1)
  = array['day','meetings_ended','meetings_held','meetings_no_show','meetings_unmarked','ratings','time_zone'],
  'feedback export: only day, time zone and meeting / rating counts');
select tests.ok(not exists (
  select 1 from networking.export_feedback('e0000000-0000-4000-8000-000000000001') x
  where to_jsonb(x)::text ilike '%sample payment gateway%' or to_jsonb(x)::text ilike '%@example.%' or to_jsonb(x)::text ilike '%Sample Attendee%'),
  'feedback export: no note, no email, no attendee name');

-- Privacy: private chat messages and contact notes (seeded in event 1) never appear in any export.
select tests.ok(not exists (
  select 1 from (
    select to_jsonb(x)::text as t from networking.export_attendees('e0000000-0000-4000-8000-000000000001') x
    union all select to_jsonb(x)::text from networking.export_meetings('e0000000-0000-4000-8000-000000000001') x
    union all select to_jsonb(x)::text from networking.export_feedback('e0000000-0000-4000-8000-000000000001') x
  ) s
  where s.t ilike '%See you at the table%' or s.t ilike '%sample volume numbers%' or s.t ilike '%pricing sheet%'
     or s.t ilike '%Follow up on sample pricing%'),
  'no chat message text and no contact note appear in any export');

-- Audit: one row per export, with who, what, which event, and how many rows.
select tests.ok((select count(*) from networking.audit_log where action like 'export.%') > :audit_before,
  'the exports above wrote audit rows');
select tests.ok((select count(*) from networking.audit_log where action = 'export.attendees' and actor_id = 'b0000000-0000-4000-8000-000000000001'
  and event_id = 'e0000000-0000-4000-8000-000000000001' and org_id = 'a0000000-0000-4000-8000-000000000001'
  and target_table = 'attendees' and (after->>'rows')::int = 12 and after->>'time_zone' = 'Asia/Manila') >= 1,
  'export.attendees: actor, org, event, row count and time zone are logged');
select tests.ok((select count(*) from networking.audit_log where action = 'export.meetings' and (after->>'rows')::int = 2) >= 1,
  'export.meetings is logged with its row count');
select tests.ok((select count(*) from networking.audit_log where action = 'export.feedback' and (after->>'rows')::int = 1) >= 1,
  'export.feedback is logged with its row count (one day)');
select tests.ok(not exists (select 1 from networking.audit_log where action like 'export.%' and after::text ilike '%@example%'),
  'audit rows hold counts, never exported personal data');
rollback;

-- Exactly one audit row per export call, with the right action.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select count(*) as n0 from networking.audit_log where action = 'export.attendees' \gset
select count(*) from networking.export_attendees('e0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from networking.audit_log where action = 'export.attendees') = :n0 + 1,
  'one export_attendees call writes exactly one export.attendees row');
select count(*) as n1 from networking.audit_log where action = 'export.meetings' \gset
select count(*) from networking.export_meetings('e0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from networking.audit_log where action = 'export.meetings') = :n1 + 1,
  'one export_meetings call writes exactly one export.meetings row');
select count(*) as n2 from networking.audit_log where action = 'export.feedback' \gset
select count(*) from networking.export_feedback('e0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from networking.audit_log where action = 'export.feedback') = :n2 + 1,
  'one export_feedback call writes exactly one export.feedback row');
rollback;

-- Another event / organization sees only its own data.
begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.ok((select count(*) from networking.export_attendees('e0000000-0000-4000-8000-000000000002')) = 2,
  'org 2 exports its own 2 invited attendees');
select tests.ok(not exists (select 1 from networking.export_attendees('e0000000-0000-4000-8000-000000000002') where email like '%@example.ph'),
  '... and none of event 1''s attendees');
select tests.ok((select count(*) from networking.export_meetings('e0000000-0000-4000-8000-000000000002')) = 0
  and (select count(*) from networking.export_feedback('e0000000-0000-4000-8000-000000000002')) = 0,
  'an event without meetings exports empty lists (the app still writes the headers)');
select tests.throws($$select * from networking.export_attendees('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'org 2 cannot export event 1 attendees');
select tests.throws($$select * from networking.export_meetings('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'org 2 cannot export event 1 meetings');
select tests.throws($$select * from networking.export_feedback('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'org 2 cannot export event 1 feedback');
rollback;

-- Who may export: owner/admin, not staff, attendees, platform admins or anon; a refused export logs nothing.
begin;
select count(*) as audit_before from networking.audit_log where action like 'export.%' \gset
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
select tests.throws($$select * from networking.export_attendees('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'staff cannot export attendees');
select tests.throws($$select * from networking.export_meetings('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'staff cannot export meetings');
select tests.throws($$select * from networking.export_feedback('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'staff cannot export feedback');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee
select tests.throws($$select * from networking.export_attendees('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'an attendee cannot export attendees');
select tests.throws($$select * from networking.export_feedback('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'an attendee cannot export feedback');
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.throws($$select * from networking.export_meetings('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'a platform admin who is not an org member cannot export');
select tests.throws($$select * from networking.export_attendees('00000000-0000-4000-8000-000000000999')$$, 'NW003', 'an unknown event is refused');
select tests.login_anon();
select tests.throws($$select * from networking.export_attendees('e0000000-0000-4000-8000-000000000001')$$, '42501', 'anon cannot call export_attendees');
select tests.throws($$select * from networking.export_meetings('e0000000-0000-4000-8000-000000000001')$$, '42501', 'anon cannot call export_meetings');
select tests.throws($$select * from networking.export_feedback('e0000000-0000-4000-8000-000000000001')$$, '42501', 'anon cannot call export_feedback');
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from networking.audit_log where action like 'export.%') = :audit_before,
  'refused exports wrote no audit rows');
rollback;

select 'done' as organizer_meetings_tests;
