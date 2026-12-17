-- NET-08-1: organizer dashboard (networking.event_dashboard). Runs after rls_test.sql (it reuses the
-- tests.* helpers), against the fake data in supabase/seed.sql. Each section is rolled back.
--
-- Seed facts the expected numbers come from (event 1 = e...01, Asia/Manila, event days Dec 10 + Dec 11):
--   10 joined attendees (01-10), 2 invited (11, 12); no attendee has a photo, so 0 complete profiles
--   5 requests, all for Dec 10 slots: 2 accepted (-> 2 scheduled meetings), 1 declined, 2 pending
--   0 requests and 0 meetings on Dec 11
-- Seeded joined_at is "when the seed ran", so sections that look at days pin joined_at first.

\set ON_ERROR_STOP 1
\set QUIET 1

-- ==========================================================================================
-- 1. figures equal the seed data (all days, Dec 10, Dec 11), for an owner and for staff
-- ==========================================================================================
begin;
update networking.attendees set joined_at = '2026-12-08 10:00+08'
where event_id = 'e0000000-0000-4000-8000-000000000001' and status = 'joined';

select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner

select tests.ok((select count(*) from networking.event_dashboard('e0000000-0000-4000-8000-000000000001')) = 3,
  'dashboard returns an all-days row plus one row per event day');
select tests.ok((select array_agg(day order by day nulls first) from networking.event_dashboard('e0000000-0000-4000-8000-000000000001'))
  = array[null, '2026-12-10', '2026-12-11']::date[], 'rows are ordered: all days, Dec 10, Dec 11');

select tests.ok((select row(attendees_joined, profiles_completed, requests_sent, requests_accepted, meetings_booked, meetings_held)
  from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null)
  = row(10, 0, 5, 2, 2, 0), 'all days: 10 joined, 0 complete, 5 requests, 2 accepted, 2 booked, 0 held (seed)');
select tests.ok((select row(attendees_joined, profiles_completed, requests_sent, requests_accepted, meetings_booked, meetings_held)
  from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day = '2026-12-10')
  = row(10, 0, 5, 2, 2, 0), 'Dec 10: all seeded requests and meetings fall on this day');
select tests.ok((select row(attendees_joined, profiles_completed, requests_sent, requests_accepted, meetings_booked, meetings_held)
  from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day = '2026-12-11')
  = row(10, 0, 0, 0, 0, 0), 'Dec 11: no requests or meetings, attendees are cumulative');

-- Figures equal a direct count of the seed tables.
select tests.ok((select attendees_joined from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null)
  = (select count(*) from networking.attendees where event_id = 'e0000000-0000-4000-8000-000000000001' and status = 'joined'),
  'attendees_joined equals the joined rows of attendees');
select tests.ok((select requests_sent from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null)
  = (select count(*) from networking.meeting_requests where event_id = 'e0000000-0000-4000-8000-000000000001'),
  'requests_sent equals the rows of meeting_requests');
select tests.ok((select requests_accepted from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null)
  = (select count(*) from networking.meeting_requests where event_id = 'e0000000-0000-4000-8000-000000000001' and status = 'accepted'),
  'requests_accepted equals the accepted requests');
select tests.ok((select meetings_booked from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null)
  = (select count(*) from networking.meetings where event_id = 'e0000000-0000-4000-8000-000000000001' and status <> 'cancelled'),
  'meetings_booked equals the non-cancelled meetings');

select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
select tests.ok((select requests_sent from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null) = 5,
  'org staff (not only owners) can open the dashboard');
rollback;

-- ==========================================================================================
-- 2. attendees joined: cumulative per local day in the event time zone
-- ==========================================================================================
begin;
update networking.attendees set joined_at = '2026-12-08 10:00+08'
where event_id = 'e0000000-0000-4000-8000-000000000001' and status = 'joined';
-- Attendee 01: Dec 10 09:00 Manila. Attendee 02: Dec 10 20:00 UTC = Dec 11 04:00 Manila (the next local day).
update networking.attendees set joined_at = '2026-12-10 09:00+08' where id = 'c0000000-0000-4000-8000-000000000001';
update networking.attendees set joined_at = '2026-12-10 20:00+00' where id = 'c0000000-0000-4000-8000-000000000002';
-- Attendee 03: joined after the last event day.
update networking.attendees set joined_at = '2026-12-20 10:00+08' where id = 'c0000000-0000-4000-8000-000000000003';

select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select attendees_joined from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day = '2026-12-10') = 8,
  'Dec 10 counts attendees joined by the end of Dec 10 local time (10 - attendee 02 - attendee 03)');
select tests.ok((select attendees_joined from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day = '2026-12-11') = 9,
  'a join at 20:00 UTC counts on the next local day in Asia/Manila (Dec 11), not on Dec 10');
select tests.ok((select attendees_joined from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null) = 10,
  'the all-days row counts every joined attendee, also those who joined after the event');
rollback;

-- ==========================================================================================
-- 3. profiles completed: same 8-item rule as profileCompleteness() in src/lib/domain/profile.ts
-- ==========================================================================================
begin;
update networking.attendees set joined_at = '2026-12-08 10:00+08'
where event_id = 'e0000000-0000-4000-8000-000000000001' and status = 'joined';
-- Attendee 01 has name, job title, company, a 60+ character bio, a link, interests and seeks:
-- only the photo is missing. Attendee 02 has no link and a 33 character bio.
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select profiles_completed from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null) = 0,
  'seed profiles have no photo, so none is complete');
rollback;

begin;
update networking.attendees set joined_at = '2026-12-08 10:00+08'
where event_id = 'e0000000-0000-4000-8000-000000000001' and status = 'joined';
update networking.attendees set photo_path = 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/photo.jpg'
where id = 'c0000000-0000-4000-8000-000000000001';

select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select profiles_completed from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null) = 1,
  'attendee 01 with a photo has all 8 items: 1 complete profile');
select tests.ok((select profiles_completed from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day = '2026-12-10') = 1,
  'a complete profile counts on the event day');
rollback;

begin;
update networking.attendees set joined_at = '2026-12-08 10:00+08'
where event_id = 'e0000000-0000-4000-8000-000000000001' and status = 'joined';
update networking.attendees set photo_path = 'p/01.jpg' where id = 'c0000000-0000-4000-8000-000000000001';
-- Attendee 02 gets a photo and a link, so it is complete too, but it joined on Dec 11 (local time).
update networking.attendees
set photo_path = 'p/02.jpg',
    links = '[{"label": "Website", "url": "https://example.ph/sample-payments"}]',
    joined_at = '2026-12-11 09:00+08'
where id = 'c0000000-0000-4000-8000-000000000002';

select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select profiles_completed from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null) = 2,
  'two complete profiles in all days');
select tests.ok((select profiles_completed from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day = '2026-12-10') = 1,
  'only attendee 01 had joined by Dec 10');
select tests.ok((select profiles_completed from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day = '2026-12-11') = 2,
  'both are counted on Dec 11');
rollback;

-- Each item is required: breaking any one of them makes the profile incomplete (a blank name is
-- impossible: attendees_name_length rejects it).
begin;
update networking.attendees set joined_at = '2026-12-08 10:00+08'
where event_id = 'e0000000-0000-4000-8000-000000000001' and status = 'joined';
-- Superuser session, acting as the org 1 owner for the function's caller check.
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000001', true);

do $$
declare
  change text;
  complete_now integer;
  baseline constant text :=
    $b$name = 'Sample Attendee 01', job_title = 'Procurement Lead', company = 'Sample Retail Corp',
       bio = 'Looking for payment and logistics partners for our sample stores.', photo_path = 'p/01.jpg',
       links = '[{"label": "Website", "url": "https://example.ph/sample-retail"}]'::jsonb$b$;
begin
  foreach change in array array[
    $c$job_title = null$c$,
    $c$company = '   '$c$,
    $c$bio = 'Too short'$c$,
    $c$bio = repeat(' ', 30)$c$,
    $c$photo_path = null$c$,
    $c$links = '[]'::jsonb$c$
  ] loop
    execute 'update networking.attendees set ' || baseline || $w$ where id = 'c0000000-0000-4000-8000-000000000001'$w$;
    execute 'update networking.attendees set ' || change || $w$ where id = 'c0000000-0000-4000-8000-000000000001'$w$;
    select d.profiles_completed into complete_now
    from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') d where d.day is null;
    if complete_now <> 0 then
      raise exception 'not ok - profile still counted as complete with: %', change;
    end if;
    raise notice 'ok - profile is incomplete with: %', change;
  end loop;

  execute 'update networking.attendees set ' || baseline || $w$ where id = 'c0000000-0000-4000-8000-000000000001'$w$;
  select d.profiles_completed into complete_now
  from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') d where d.day is null;
  if complete_now <> 1 then
    raise exception 'not ok - restored profile should be complete again';
  end if;
  raise notice 'ok - restoring every item makes the profile complete again';

  delete from networking.attendee_tags
  where attendee_id = 'c0000000-0000-4000-8000-000000000001' and kind = 'interest';
  select d.profiles_completed into complete_now
  from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') d where d.day is null;
  if complete_now <> 0 then raise exception 'not ok - profile without an interest counted as complete'; end if;
  raise notice 'ok - profile is incomplete without an interest';
end;
$$;
rollback;

begin;
update networking.attendees set joined_at = '2026-12-08 10:00+08'
where event_id = 'e0000000-0000-4000-8000-000000000001' and status = 'joined';
update networking.attendees set photo_path = 'p/01.jpg' where id = 'c0000000-0000-4000-8000-000000000001';
delete from networking.attendee_tags
where attendee_id = 'c0000000-0000-4000-8000-000000000001' and kind in ('offer', 'seek');
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select profiles_completed from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null) = 0,
  'a profile with no offer and no seek is incomplete');
rollback;

-- ==========================================================================================
-- 4. requests and meetings: statuses and days
-- ==========================================================================================
begin;
-- Mark the two seeded meetings: one held, one no_show. Both still count as booked.
update networking.meetings set status = 'held'
where id = (select id from networking.meetings order by created_at, id limit 1);
update networking.meetings set status = 'no_show' where status = 'scheduled';
-- Two requests for a Dec 11 slot (declined, cancelled): "sent" counts every status.
insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id, status, responded_at)
select 'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-000000000008',
       s.id, v.status, now()
from (select id from networking.slots
      where event_id = 'e0000000-0000-4000-8000-000000000001' and starts_at = '2026-12-11 13:00+08') s,
     (values ('declined'), ('cancelled')) as v (status);

select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select row(requests_sent, requests_accepted, meetings_booked, meetings_held)
  from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day = '2026-12-10') = row(5, 2, 2, 1),
  'Dec 10: held and no_show meetings are both booked, one is held');
select tests.ok((select row(requests_sent, requests_accepted, meetings_booked, meetings_held)
  from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day = '2026-12-11') = row(2, 0, 0, 0),
  'Dec 11: declined and cancelled requests count as sent, none accepted');
select tests.ok((select row(requests_sent, requests_accepted, meetings_booked, meetings_held)
  from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null) = row(7, 2, 2, 1),
  'all days: the day rows add up for requests and meetings');
rollback;

begin;
-- A cancelled meeting is not booked (and so cannot be held).
update networking.meetings set status = 'cancelled'
where id = (select id from networking.meetings order by created_at, id limit 1);
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select row(meetings_booked, meetings_held)
  from networking.event_dashboard('e0000000-0000-4000-8000-000000000001') where day is null) = row(1, 0),
  'a cancelled meeting is not counted as booked');
rollback;

-- ==========================================================================================
-- 5. only organizers of the event's org can read the figures
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- Sample Attendee 01 (joined, not staff)
select tests.throws($$select * from networking.event_dashboard('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  'an attendee of the event cannot read the dashboard');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.throws($$select * from networking.event_dashboard('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  'an organizer of another org cannot read the dashboard');
select tests.ok((select count(*) from networking.event_dashboard('e0000000-0000-4000-8000-000000000002')) = 3,
  'org 2 owner reads their own event (all days + 2 days)');
select tests.ok((select row(attendees_joined, profiles_completed, requests_sent, requests_accepted, meetings_booked, meetings_held)
  from networking.event_dashboard('e0000000-0000-4000-8000-000000000002') where day is null) = row(0, 0, 0, 0, 0, 0),
  'event 2 has only invited attendees, so every figure is 0 (event 1 data does not leak in)');
select tests.throws($$select * from networking.event_dashboard('00000000-0000-4000-8000-000000000999')$$, 'NW003',
  'an unknown event id is refused the same way as a foreign one');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin: read-only operator, not an organizer
select tests.throws($$select * from networking.event_dashboard('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  'a platform admin who is not an org member cannot read the organizer dashboard');
rollback;

begin;
select tests.login_anon();
select tests.throws($$select * from networking.event_dashboard('e0000000-0000-4000-8000-000000000001')$$, '42501',
  'anon cannot call event_dashboard');
rollback;

select 'done' as dashboard_tests;
