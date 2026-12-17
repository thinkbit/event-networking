-- NET-08-3: security and scale checks for the organizer dashboard, meetings table and exports.
-- Runs after rls_test.sql (reuses the tests.* helpers) against supabase/seed.sql. Each section is
-- rolled back, so the 5,000-attendee data below never survives the file.
--
-- Seed facts (event 1 = e...01, org 1; Asia/Manila): 12 attendees (10 joined, 2 invited), 5 requests,
-- 2 accepted -> 2 scheduled meetings on Dec 10, 2 feedback rows, 2 groups used (Buyer, Seller, Sponsor).
-- Users: b...01 org 1 owner, b...02 org 1 staff, b...03 org 2 owner (other organization),
--        b...04 platform admin (no org role), b...11 = Sample Attendee 01.

\set ON_ERROR_STOP 1
\set QUIET 1

select id as meeting1 from networking.meetings where request_id = '92000000-0000-4000-8000-000000000001' \gset

-- ==========================================================================================
-- 1. Another organization reaches nothing of this event: tables, RPCs, audit log
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner

select tests.ok((select count(*) from networking.meetings where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  'org 2 owner reads no meeting of event 1 straight from the table');
select tests.ok((select count(*) from networking.meeting_participants where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  '... nor meeting_participants');
select tests.ok((select count(*) from networking.meeting_feedback where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  '... nor meeting feedback');
select tests.ok((select count(*) from networking.attendees where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  '... nor the attendee list (emails)');
select tests.ok((select count(*) from networking.audit_log where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  '... nor the audit log of event 1');
select tests.ok((select count(*) from networking.meeting_requests where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  '... nor the meeting requests');

select tests.throws($$select * from networking.event_dashboard('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  'org 2 owner cannot read the dashboard of event 1');
select tests.throws($$select * from networking.event_meetings('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  'org 2 owner cannot list the meetings of event 1');
select tests.throws($$select * from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_status => 'held', p_limit => 200)$$, 'NW003',
  '... with any filter either');
select tests.throws($$select * from networking.export_meetings('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  'org 2 owner cannot export the meetings of event 1');
select tests.throws($$select * from networking.export_attendees('e0000000-0000-4000-8000-000000000001', 1000, 0)$$, 'NW003',
  '... the attendees (paged call too)');
select tests.throws($$select * from networking.export_feedback('e0000000-0000-4000-8000-000000000001', 1000, 0)$$, 'NW003',
  '... or the feedback (paged call too)');
select tests.throws($$select * from networking.export_attendees('e0000000-0000-4000-8000-000000000001', 1000, 1000)$$, 'NW003',
  '... a later page is refused as well');
select tests.throws($$select networking.mark_meeting_outcome('$$ || :'meeting1' || $$', 'no_show')$$, 'NW003',
  'org 2 owner cannot mark a meeting of event 1');

-- Writes straight to the table: RLS shows them no row, so nothing changes (and clients cannot update status anyway).
update networking.meetings set status = 'held' where id = :'meeting1';
select tests.ok((select count(*) from networking.audit_log where action in ('meeting.held', 'meeting.no_show')) = 0,
  'no outcome audit rows were written by the refused attempts');
rollback;

-- The attempts above changed nothing in event 1 (read as its owner).
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select status from networking.meetings where id = :'meeting1') = 'scheduled',
  'meeting 1 is still scheduled after the cross-organization attempts');
select tests.ok((select count(*) from networking.audit_log where event_id = 'e0000000-0000-4000-8000-000000000001' and action like 'export.%') = 0,
  'refused exports of another organization left no audit rows');
rollback;

-- ==========================================================================================
-- 2. Staff can view, only owners and admins export
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
select tests.ok((select count(*) from networking.event_meetings('e0000000-0000-4000-8000-000000000001')) = 2,
  'staff view the meetings table');
select tests.ok((select attendees_joined from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null) = 10,
  'staff view the dashboard');
select tests.throws($$select * from networking.export_attendees('e0000000-0000-4000-8000-000000000001', 1000, 0)$$, 'NW003',
  'staff cannot export attendees (first page)');
select tests.throws($$select * from networking.export_attendees('e0000000-0000-4000-8000-000000000001', 1000, 1000)$$, 'NW003',
  '... nor read a later page');
select tests.throws($$select * from networking.export_meetings('e0000000-0000-4000-8000-000000000001', 1000, 0)$$, 'NW003',
  'staff cannot export meetings');
select tests.throws($$select * from networking.export_feedback('e0000000-0000-4000-8000-000000000001', 1000, 0)$$, 'NW003',
  'staff cannot export feedback');
rollback;

-- An org admin (not only the owner) may export; make organizer 02 an admin for this check.
begin;
update networking.org_roles set role = 'admin'
 where org_id = 'a0000000-0000-4000-8000-000000000001' and profile_id = 'b0000000-0000-4000-8000-000000000002';
select tests.login('b0000000-0000-4000-8000-000000000002');
select tests.ok((select count(*) from networking.export_meetings('e0000000-0000-4000-8000-000000000001')) = 2,
  'an org admin can export');
select tests.ok((select count(*) from networking.audit_log where action = 'export.meetings'
  and actor_id = 'b0000000-0000-4000-8000-000000000002') = 1, '... and the audit row names the admin');
rollback;

-- ==========================================================================================
-- 3. Exports page through large events: 5,000 attendees, 2,000 meetings, 1,000 feedback rows
-- ==========================================================================================
begin;

-- 5,000 more attendees (invited, fake placeholder names), two groups.
insert into networking.attendees (event_id, email, name, company, group_id, status)
select 'e0000000-0000-4000-8000-000000000001',
       'bulk' || lpad(i::text, 5, '0') || '@example.ph',
       'Bulk Attendee ' || lpad(i::text, 5, '0'),
       'Sample Bulk Co. ' || (i % 50),
       case when i % 2 = 0 then 'f0000000-0000-4000-8000-000000000001'::uuid else 'f0000000-0000-4000-8000-000000000002'::uuid end,
       'invited'
from generate_series(1, 5000) as i;

-- 2,000 meetings: 1,000 locations x 2 slots, every attendee in at most one meeting per slot.
insert into networking.meeting_windows (id, event_id, day, start_at, end_at, slot_minutes)
values ('d1000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', '2026-12-11',
        '2026-12-11 16:00+08', '2026-12-11 16:20+08', 10);
insert into networking.slots (id, event_id, window_id, starts_at, ends_at) values
  ('d2000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', '2026-12-11 16:00+08', '2026-12-11 16:10+08'),
  ('d2000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', '2026-12-11 16:10+08', '2026-12-11 16:20+08');
insert into networking.locations (id, event_id, name, sort_order)
select ('d3000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'e0000000-0000-4000-8000-000000000001',
       'Bulk Table ' || lpad(i::text, 4, '0'), 100 + i
from generate_series(1, 1000) as i;

create temp table bulk_attendees on commit drop as
select id, row_number() over (order by email) as n
from networking.attendees where email like 'bulk%@example.ph';

insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b, status)
select 'e0000000-0000-4000-8000-000000000001',
       ('d2000000-0000-4000-8000-00000000000' || s)::uuid,
       ('d3000000-0000-4000-8000-' || lpad(l::text, 12, '0'))::uuid,
       a.id, b.id, 'scheduled'
from generate_series(1, 2) as s
cross join generate_series(1, 1000) as l
join bulk_attendees a on a.n = (s - 1) * 2000 + l * 2 - 1
join bulk_attendees b on b.n = (s - 1) * 2000 + l * 2;

insert into networking.meeting_feedback (event_id, meeting_id, attendee_id, useful, happened, note)
select m.event_id, m.id, m.attendee_a, true, true, 'Bulk feedback ' || row_number() over (order by m.id)
from (select * from networking.meetings where location_id::text like 'd3000000%' order by id limit 1000) m;

select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner

-- Attendees: page by page, exactly as the CSV download does (1,000 per page).
do $$
declare
  t0 timestamptz := clock_timestamp();
  v_total int;
  v_distinct int;
begin
  select count(*), count(distinct x.email) into v_total, v_distinct
  from generate_series(0, 5000, 1000) as o,
       lateral networking.export_attendees('e0000000-0000-4000-8000-000000000001', 1000, o) as x;
  if v_total <> 5012 or v_distinct <> 5012 then
    raise exception 'not ok - paged attendee export returned % rows (% distinct), expected 5012', v_total, v_distinct;
  end if;
  if clock_timestamp() - t0 > interval '10 seconds' then
    raise exception 'not ok - the paged attendee export took %', clock_timestamp() - t0;
  end if;
  raise notice 'ok - the paged attendee export returns all 5,012 attendees once each, in %', clock_timestamp() - t0;
end;
$$;
select tests.ok((select count(*) from networking.audit_log where action = 'export.attendees') = 1,
  'six pages are one export: exactly one audit row (written by the first page)');
select tests.ok((select (after->>'rows')::int from networking.audit_log where action = 'export.attendees') = 5012,
  '... saying how many rows were exported (5,012)');
select tests.ok((select actor_id from networking.audit_log where action = 'export.attendees') = 'b0000000-0000-4000-8000-000000000001',
  '... and who exported');

-- Meetings and feedback the same way.
do $$
declare
  t0 timestamptz := clock_timestamp();
  v_total int;
  v_distinct int;
begin
  select count(*), count(distinct x.meeting_id) into v_total, v_distinct
  from generate_series(0, 2000, 1000) as o,
       lateral networking.export_meetings('e0000000-0000-4000-8000-000000000001', 1000, o) as x;
  if v_total <> 2002 or v_distinct <> 2002 then
    raise exception 'not ok - paged meeting export returned % rows (% distinct), expected 2002', v_total, v_distinct;
  end if;
  if clock_timestamp() - t0 > interval '10 seconds' then
    raise exception 'not ok - the paged meeting export took %', clock_timestamp() - t0;
  end if;
  raise notice 'ok - the paged meeting export returns all 2,002 meetings once each, in %', clock_timestamp() - t0;

  -- NET-07-5: the feedback export is per day, so it stays a handful of rows however many ratings exist,
  -- and its rating counts add up to every rating (2 seeded + 1,000 bulk).
  t0 := clock_timestamp();
  select count(*), coalesce(sum(x.ratings), 0) into v_total, v_distinct
  from networking.export_feedback('e0000000-0000-4000-8000-000000000001', 1000, 0) as x;
  if v_total > 10 or v_distinct <> 1002 then
    raise exception 'not ok - feedback export returned % day rows with % ratings, expected a few days and 1002', v_total, v_distinct;
  end if;
  if clock_timestamp() - t0 > interval '10 seconds' then
    raise exception 'not ok - the feedback export took %', clock_timestamp() - t0;
  end if;
  raise notice 'ok - the feedback export counts all 1,002 ratings in % day rows, in %', v_total, clock_timestamp() - t0;
end;
$$;
select tests.ok((select count(*) from networking.audit_log where action = 'export.meetings') = 1
  and (select (after->>'rows')::int from networking.audit_log where action = 'export.meetings') = 2002,
  'three meeting pages: one audit row with 2,002 rows');
select tests.ok((select count(*) from networking.audit_log where action = 'export.feedback') = 1
  and (select (after->>'rows')::int from networking.audit_log where action = 'export.feedback') <= 10,
  'the feedback export: one audit row, counting day rows');

-- The dashboard and the meetings table stay fast on the same large event.
do $$
declare
  t0 timestamptz := clock_timestamp();
  v_row record;
  v_meetings bigint;
begin
  select * into v_row from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null;
  if v_row.attendees_joined <> 10 or v_row.meetings_booked <> 2002 or v_row.requests_sent <> 5 then
    raise exception 'not ok - dashboard on the large event: % joined, % booked, % requests', v_row.attendees_joined, v_row.meetings_booked, v_row.requests_sent;
  end if;
  select max(total_count) into v_meetings from networking.event_meetings('e0000000-0000-4000-8000-000000000001', p_limit => 25, p_offset => 1000);
  if v_meetings <> 2002 then
    raise exception 'not ok - meetings table total on the large event: %', v_meetings;
  end if;
  if clock_timestamp() - t0 > interval '5 seconds' then
    raise exception 'not ok - the dashboard and one meetings page took %', clock_timestamp() - t0;
  end if;
  raise notice 'ok - dashboard (10 joined, 2,002 booked) and a meetings page on the large event, in %', clock_timestamp() - t0;
end;
$$;

-- Page mechanics.
select tests.ok((select count(*) from networking.export_attendees('e0000000-0000-4000-8000-000000000001', 1000, 0)) = 1000,
  'a page holds at most the page size (1,000)');
select tests.ok((select count(*) from networking.export_attendees('e0000000-0000-4000-8000-000000000001', 1000, 5000)) = 12,
  'the last page holds the remainder (12)');
select tests.ok((select count(*) from networking.export_attendees('e0000000-0000-4000-8000-000000000001', 1000, 6000)) = 0,
  'a page past the end is empty');
select tests.ok((select count(*) from networking.export_attendees('e0000000-0000-4000-8000-000000000001', 5000, 0)) = 1000,
  'a page size above 1,000 is clamped to 1,000 (the API returns at most 1,000 rows per call)');
select tests.ok((select count(*) from networking.export_attendees('e0000000-0000-4000-8000-000000000001', 0, 0)) = 1
  and (select count(*) from networking.export_attendees('e0000000-0000-4000-8000-000000000001', -4, -9)) = 1,
  'a bad page size or offset is clamped, not an error');
select tests.ok((select array_agg(email) from networking.export_attendees('e0000000-0000-4000-8000-000000000001', 5, 100))
  = (select array_agg(email) from networking.export_attendees('e0000000-0000-4000-8000-000000000001', 5, 100)),
  'the order is stable between calls (so pages never overlap or skip rows)');
-- Without paging arguments the first page comes back (old callers keep working, now bounded).
select tests.ok((select count(*) from networking.export_meetings('e0000000-0000-4000-8000-000000000001')) = 1000,
  'a call without paging arguments returns the first 1,000 rows only');
rollback;

-- ==========================================================================================
-- 4. The audit row never holds exported data
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select count(*) from networking.export_attendees('e0000000-0000-4000-8000-000000000001');
select count(*) from networking.export_feedback('e0000000-0000-4000-8000-000000000001');
select tests.ok(not exists (
  select 1 from networking.audit_log
  where action like 'export.%'
    and (before is not null or (after - 'rows' - 'time_zone') <> '{}'::jsonb or target_id is not null)),
  'export audit rows hold only the row count and time zone (no emails, names or notes)');
select tests.ok(not exists (select 1 from networking.audit_log where action like 'export.%' and (after::text ilike '%@example.%' or after::text ilike '%Sample%')),
  '... not even by accident');
rollback;
