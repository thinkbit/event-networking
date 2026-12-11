-- RLS and RPC tests for the networking schema. Run with supabase/tests/run.sh (fresh database:
-- auth stub + migrations + seed + this file). Every check prints "NOTICE:  ok - ..." or aborts
-- with "not ok - ...". Each section runs in its own transaction and is rolled back.
--
-- Ids come from supabase/seed.sql:
--   users  b...01 org1 owner, b...02 org1 staff, b...03 org2 owner, b...04 platform admin,
--          b...11..b...22 = accounts of Sample Attendee 01..12 (11, 12 not joined yet)
--   attendees c...01..c...12 (event 1), event 1 = e...01 (open, org1), event 2 = e...02 (draft, org2)

\set ON_ERROR_STOP 1
\set QUIET 1

-- ------------------------------------------------------------------------------------------
-- Test helpers
-- ------------------------------------------------------------------------------------------
create schema tests;
grant usage on schema tests to anon, authenticated;

create function tests.ok(condition boolean, description text)
returns void
language plpgsql
as $$
begin
  if condition is not true then
    raise exception 'not ok - %', description;
  end if;
  raise notice 'ok - %', description;
end;
$$;

-- Runs `statement` as the current role and checks it fails with SQLSTATE `expected`.
create function tests.throws(statement text, expected text, description text)
returns void
language plpgsql
as $$
declare
  v_state text;
  v_message text;
begin
  begin
    execute statement;
  exception when others then
    v_state := sqlstate;
    v_message := sqlerrm;
  end;
  if v_state is distinct from expected then
    raise exception 'not ok - % (expected %, got %: %)', description, expected,
      coalesce(v_state, 'no error'), coalesce(v_message, '');
  end if;
  raise notice 'ok - % (%)', description, expected;
end;
$$;

-- Impersonate a signed-in user / anon for the rest of the transaction.
create function tests.login(user_id uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', user_id::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

create function tests.login_anon()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('role', 'anon', true);
end;
$$;

grant execute on all functions in schema tests to anon, authenticated;

-- Badge codes are private; read them as the superuser before impersonating anyone.
select badge_code as badge01 from networking.attendees where id = 'c0000000-0000-4000-8000-000000000001' \gset
select badge_code as badge06 from networking.attendees where id = 'c0000000-0000-4000-8000-000000000006' \gset

-- ==========================================================================================
-- 1. anon gets nothing
-- ==========================================================================================
begin;
select tests.login_anon();
select tests.throws('select * from networking.events', '42501', 'anon cannot read events');
select tests.throws('select * from networking.organizations', '42501', 'anon cannot read organizations');
select tests.throws('select * from networking.attendees', '42501', 'anon cannot read attendees');
select tests.throws('select * from networking.attendee_directory', '42501', 'anon cannot read the directory view');
select tests.throws('select * from networking.meetings', '42501', 'anon cannot read meetings');
select tests.throws('select * from networking.messages', '42501', 'anon cannot read messages');
select tests.throws($$insert into networking.outbox (org_id, to_email, template) values ('a0000000-0000-4000-8000-000000000001', 'x@example.com', 'x')$$,
  '42501', 'anon cannot write the outbox');
select tests.throws($$select networking.join_event('EXPO2026')$$, '42501', 'anon cannot call join_event');
select tests.throws($$select networking.accept_meeting_request('92000000-0000-4000-8000-000000000002')$$, '42501', 'anon cannot call accept_meeting_request');
select tests.throws($$select networking.can_see_attendee('c0000000-0000-4000-8000-000000000001')$$, '42501', 'anon cannot call helper functions');
rollback;

-- ==========================================================================================
-- 2. cross-org isolation and organizer roles
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.ok((select count(*) from networking.events) = 1, 'org 2 owner sees only their own event');
select tests.ok((select count(*) from networking.organizations) = 1, 'org 2 owner sees only their own organization');
select tests.ok((select count(*) from networking.attendees where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  'org 2 owner sees no attendees of org 1');
select tests.ok((select count(*) from networking.attendee_directory where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  'org 2 owner sees nobody of org 1 in the directory');
select tests.ok((select count(*) from networking.meetings) = 0, 'org 2 owner sees no meetings of org 1');
select tests.ok((select count(*) from networking.tags) = 0, 'org 2 owner sees no tags of org 1');
select tests.throws($$insert into networking.attendees (event_id, email, name) values ('e0000000-0000-4000-8000-000000000001', 'intruder@example.com', 'Sample Intruder')$$,
  '42501', 'org 2 owner cannot add attendees to an org 1 event');
select tests.throws($$insert into networking.events (org_id, name, slug, starts_on, ends_on) values ('a0000000-0000-4000-8000-000000000001', 'Sample Hijack', 'sample-hijack', '2027-01-01', '2027-01-01')$$,
  '42501', 'org 2 owner cannot create events in org 1');
with u as (update networking.events set name = 'Changed' where id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'org 2 owner cannot update an org 1 event');
select tests.ok(networking.can_manage_event('e0000000-0000-4000-8000-000000000002'), 'org 2 owner manages event 2');
select tests.ok(not networking.can_manage_event('e0000000-0000-4000-8000-000000000001'), 'org 2 owner does not manage event 1');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner
select tests.ok((select count(*) from networking.attendees where event_id = 'e0000000-0000-4000-8000-000000000002') = 0,
  'org 1 owner sees no attendees of org 2');
-- Composite FK: an event-1 attendee cannot point at an event-2 group.
select tests.throws($$update networking.attendees set group_id = 'f0000000-0000-4000-8000-000000000021' where id = 'c0000000-0000-4000-8000-000000000003'$$,
  '23503', 'composite FK stops an attendee from using another event''s group');
select tests.ok((select count(*) from networking.attendee_directory where event_id = 'e0000000-0000-4000-8000-000000000001') = 10,
  'organizer sees every joined attendee, including hidden and matches-only');
select tests.ok((select count(*) from networking.messages) = 0, 'organizers cannot read private messages');
select tests.ok((select count(*) from networking.contacts) = 0, 'organizers cannot read private contacts');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
select tests.ok((select count(*) from networking.attendees where event_id = 'e0000000-0000-4000-8000-000000000001') = 12,
  'org 1 staff sees all event 1 attendees (with emails)');
select tests.throws($$insert into networking.events (org_id, name, slug, starts_on, ends_on) values ('a0000000-0000-4000-8000-000000000001', 'Sample Staff Event', 'sample-staff-event', '2027-01-01', '2027-01-01')$$,
  '42501', 'staff cannot create events (owner/admin only)');
select tests.throws($$insert into networking.org_roles (org_id, profile_id, role) values ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000011', 'admin')$$,
  '42501', 'staff cannot grant org roles');
with u as (update networking.events set venue = 'Sample Hall C' where id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'staff cannot edit their org''s event (owner/admin only since NET-01-1)');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.ok((select count(*) from networking.events) = 2, 'platform admin can read events of every org');
select tests.ok((select count(*) from networking.meetings) = 2, 'platform admin can read meetings');
select tests.ok((select count(*) from networking.messages) = 0, 'platform admin cannot read private messages');
with u as (update networking.events set name = 'Changed' returning 1)
select tests.ok((select count(*) from u) = 0, 'platform admin cannot update events (read-only)');
select tests.throws($$insert into networking.attendees (event_id, email, name) values ('e0000000-0000-4000-8000-000000000001', 'admin.add@example.com', 'Sample Admin Add')$$,
  '42501', 'platform admin cannot add attendees');
rollback;

-- ==========================================================================================
-- 3. attendee visibility: hidden, matches-only, blocks, invited
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- Sample Attendee 01 (buyer)
select tests.ok((select count(*) from networking.attendees) = 1, 'attendee reads only their own row from the attendees table');
select tests.ok(not exists (select 1 from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000009'),
  'hidden attendee is not visible to an unrelated attendee');
select tests.ok(not exists (select 1 from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000008'),
  'matches-only attendee is not visible to a non-match');
select tests.ok(not exists (select 1 from networking.attendee_directory where id in ('c0000000-0000-4000-8000-000000000011', 'c0000000-0000-4000-8000-000000000012')),
  'invited (not joined) attendees are not in the directory');
select tests.ok((select count(*) from networking.attendee_directory) = 8, 'attendee 01 sees 8 people (self + 7 visible)');
select tests.ok((select count(*) from networking.attendee_tags where attendee_id = 'c0000000-0000-4000-8000-000000000009') = 0,
  'tags of a hidden attendee are not readable');
select tests.ok((select count(*) from networking.events) = 1, 'attendee sees only the event they joined');
select tests.ok((select count(*) from networking.organizations) = 1, 'attendee sees the organizer of their event only');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000016'); -- Sample Attendee 06 (buyer, seeks security)
select tests.ok(exists (select 1 from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000008'),
  'matches-only attendee is visible to a match (offer meets seek)');
select tests.ok(not exists (select 1 from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000005'),
  'blocker does not see the attendee they blocked');
select tests.ok((select count(*) from networking.attendee_blocks) = 1, 'blocker sees their own block');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000015'); -- Sample Attendee 05 (blocked by 06)
select tests.ok(not exists (select 1 from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000006'),
  'blocked attendee does not see the blocker');
select tests.ok((select count(*) from networking.attendee_blocks) = 0, 'blocked attendee cannot see that a block exists');
select tests.ok(not networking.can_see_attendee('c0000000-0000-4000-8000-000000000006'), 'can_see_attendee() honors blocks');
rollback;

begin;
-- A hidden attendee becomes visible to someone they share a meeting request with.
select tests.login('b0000000-0000-4000-8000-000000000019'); -- Sample Attendee 09 (hidden buyer)
insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id, message)
select 'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000009', 'c0000000-0000-4000-8000-000000000002', s.id, 'Sample hello'
from networking.slots s where s.starts_at = '2026-12-10 11:00+08';
select tests.login('b0000000-0000-4000-8000-000000000012'); -- Sample Attendee 02
select tests.ok(exists (select 1 from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000009'),
  'hidden attendee is visible to someone they sent a request to');
rollback;

-- ==========================================================================================
-- 4. meeting requests: group rules, blocks, visibility, forging
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 buyer
select tests.ok(not networking.can_request_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003'),
  'can_request_meeting(): buyer -> buyer is not allowed by group rules');
select tests.ok(networking.can_request_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004'),
  'can_request_meeting(): buyer -> seller is allowed');
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  select 'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', s.id
  from networking.slots s where s.starts_at = '2026-12-10 11:00+08'$$,
  'NW003', 'request to a non-allowed group pair is rejected with NW003 (NET-03-2)');
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  select 'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000004', s.id
  from networking.slots s where s.starts_at = '2026-12-10 11:00+08'$$,
  '42501', 'cannot send a request on behalf of another attendee');
insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id, message)
select 'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', s.id, 'Sample logistics chat'
from networking.slots s where s.starts_at = '2026-12-10 11:00+08';
select tests.ok((select count(*) from networking.meeting_requests where status = 'pending' and from_attendee_id = 'c0000000-0000-4000-8000-000000000001') = 1,
  'allowed request (buyer -> seller) is inserted');
select tests.throws($$update networking.meeting_requests set status = 'accepted' where from_attendee_id = 'c0000000-0000-4000-8000-000000000001' and status = 'pending'$$,
  'NW004', 'requests cannot be accepted by a plain update');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 seller
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  select 'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000005', s.id
  from networking.slots s where s.starts_at = '2026-12-10 11:00+08'$$,
  'NW003', 'seller -> sponsor request is rejected by group rules with NW003 (NET-03-2)');
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  select 'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000009', s.id
  from networking.slots s where s.starts_at = '2026-12-10 11:00+08'$$,
  '42501', 'request to a hidden attendee is rejected');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 buyer, blocked 05 (sponsor)
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  select 'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000005', s.id
  from networking.slots s where s.starts_at = '2026-12-10 11:00+08'$$,
  '42501', 'request across a block is rejected');
rollback;

-- ==========================================================================================
-- 5. accept_meeting_request + double-booking constraints
-- ==========================================================================================
begin;
select tests.ok(
  (select l.name from networking.meetings m join networking.locations l on l.id = m.location_id
   where m.request_id = '92000000-0000-4000-8000-000000000003') = 'Sponsor Booth A',
  'seeded sponsor meeting got the location reserved for sponsors');

select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03 = sender of request 2
select tests.throws($$select networking.accept_meeting_request('92000000-0000-4000-8000-000000000002')$$,
  'NW003', 'the sender cannot accept their own request');
select tests.throws($$select networking.accept_meeting_request('00000000-0000-4000-8000-000000000000')$$,
  'NW005', 'unknown request id');

select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04 = recipient of request 2 (09:15)
select tests.ok(networking.accept_meeting_request('92000000-0000-4000-8000-000000000002') is not null,
  'recipient accepts a pending request');
select tests.ok(
  (select l.name from networking.meetings m join networking.locations l on l.id = m.location_id
   where m.request_id = '92000000-0000-4000-8000-000000000002') = 'Table 1',
  'accept assigned the first free unreserved location');
select tests.ok((select status from networking.meeting_requests where id = '92000000-0000-4000-8000-000000000002') = 'accepted',
  'request is marked accepted');
select tests.ok((select count(*) from networking.meeting_participants where meeting_id =
  (select id from networking.meetings where request_id = '92000000-0000-4000-8000-000000000002')) = 1,
  'participant sees only their own participant row');
select tests.throws($$select networking.accept_meeting_request('92000000-0000-4000-8000-000000000002')$$,
  'NW004', 'accepting twice fails (not pending)');

-- 06 (buyer) asks 04 (seller) for the same 09:15 slot; 04 is now busy.
select tests.login('b0000000-0000-4000-8000-000000000016');
insert into networking.meeting_requests (id, event_id, from_attendee_id, to_attendee_id, slot_id)
select '93000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001',
       'c0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000004', s.id
from networking.slots s where s.starts_at = '2026-12-10 09:15+08';
select tests.login('b0000000-0000-4000-8000-000000000014');
select tests.throws($$select networking.accept_meeting_request('93000000-0000-4000-8000-000000000001')$$,
  'NW001', 'accept fails with NW001 when the recipient is already booked in the slot');

-- 01 asks 04 for 11:15 (pending; does not make 04 busy).
select tests.login('b0000000-0000-4000-8000-000000000011');
insert into networking.meeting_requests (id, event_id, from_attendee_id, to_attendee_id, slot_id)
select '93000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001',
       'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', s.id
from networking.slots s where s.starts_at = '2026-12-10 11:15+08';
select tests.login('b0000000-0000-4000-8000-000000000012');
select tests.ok(
  (select count(*) from networking.attendee_busy_slots('c0000000-0000-4000-8000-000000000004')) = 2,
  'attendee_busy_slots() shows a visible attendee''s meeting + blocked slot');

-- Attendee may cancel their meeting but not mark it held.
select tests.login('b0000000-0000-4000-8000-000000000014');
select tests.throws($$update networking.meetings set status = 'held' where request_id = '92000000-0000-4000-8000-000000000002'$$,
  'NW004', 'attendee cannot mark a meeting held');
select tests.throws($$update networking.meetings set location_id = '91000000-0000-4000-8000-000000000002' where request_id = '92000000-0000-4000-8000-000000000002'$$,
  '42501', 'attendee cannot move a meeting');
update networking.meetings set status = 'cancelled' where request_id = '92000000-0000-4000-8000-000000000002';
select tests.ok((select status from networking.meeting_participants where attendee_id = 'c0000000-0000-4000-8000-000000000004'
  and meeting_id = (select id from networking.meetings where request_id = '92000000-0000-4000-8000-000000000002')) = 'cancelled',
  'cancelling a meeting frees the participant rows');
rollback;

-- Raw constraint checks (as the database owner, bypassing RLS and RPC checks).
begin;
select tests.throws($$insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
  select 'e0000000-0000-4000-8000-000000000001', s.id, '91000000-0000-4000-8000-000000000002',
         'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000007'
  from networking.slots s where s.starts_at = '2026-12-10 09:00+08'$$,
  '23505', 'DB rejects a second scheduled meeting for the same attendee in a slot');
select tests.throws($$insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
  select 'e0000000-0000-4000-8000-000000000001', s.id, '91000000-0000-4000-8000-000000000001',
         'c0000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-000000000010'
  from networking.slots s where s.starts_at = '2026-12-10 09:00+08'$$,
  '23505', 'DB rejects a second scheduled meeting at the same location in a slot');
select tests.throws($$insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
  select 'e0000000-0000-4000-8000-000000000001', s.id, '91000000-0000-4000-8000-000000000002',
         'c0000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-000000000021'
  from networking.slots s where s.starts_at = '2026-12-10 09:00+08'$$,
  '23503', 'DB rejects a meeting with an attendee of another event');
select tests.throws($$insert into networking.slots (event_id, window_id, starts_at, ends_at)
  values ('e0000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000001', '2026-12-10 09:05+08', '2026-12-10 09:20+08')$$,
  '23P01', 'DB rejects overlapping slots in one event');
-- A cancelled meeting no longer holds the slot.
update networking.meetings set status = 'cancelled' where request_id = '92000000-0000-4000-8000-000000000001';
insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
select 'e0000000-0000-4000-8000-000000000001', s.id, '91000000-0000-4000-8000-000000000001',
       'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000007'
from networking.slots s where s.starts_at = '2026-12-10 09:00+08';
select tests.ok(true, 'slot and location are free again after cancelling');
rollback;

-- NW002: no free eligible location.
begin;
update networking.locations set active = false
where name in ('Table 2', 'Table 3', 'Table 4');
insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
select 'e0000000-0000-4000-8000-000000000001', s.id, '91000000-0000-4000-8000-000000000001',
       'c0000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-000000000010'
from networking.slots s where s.starts_at = '2026-12-10 09:15+08';
select tests.login('b0000000-0000-4000-8000-000000000014');
select tests.throws($$select networking.accept_meeting_request('92000000-0000-4000-8000-000000000002')$$,
  'NW002', 'accept fails with NW002 when only a reserved (sponsor) location is free');
rollback;

-- NW006: event not open.
begin;
update networking.events set status = 'closed' where id = 'e0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000014');
select tests.throws($$select networking.accept_meeting_request('92000000-0000-4000-8000-000000000002')$$,
  'NW006', 'accept fails with NW006 when the event is closed');
rollback;

-- ==========================================================================================
-- 6. messages are gated by an accepted meeting
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 has a meeting with 02
insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'Sample message');
select tests.ok(true, 'attendee can message someone they have an accepted meeting with');
select tests.throws($$insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'Sample message')$$,
  '42501', 'messages without an accepted meeting are rejected');
select tests.throws($$insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000004', 'Forged')$$,
  '42501', 'cannot send a message as another attendee');
select tests.ok((select count(*) from networking.messages where read_at is null and recipient_attendee_id = 'c0000000-0000-4000-8000-000000000001') = 1,
  'recipient sees their unread message');
update networking.messages set read_at = now() where recipient_attendee_id = 'c0000000-0000-4000-8000-000000000001' and read_at is null;
select tests.ok((select count(*) from networking.messages where read_at is null and recipient_attendee_id = 'c0000000-0000-4000-8000-000000000001') = 0,
  'recipient can mark messages read');
select tests.throws($$update networking.messages set body = 'edited' where recipient_attendee_id = 'c0000000-0000-4000-8000-000000000001'$$,
  '42501', 'message body cannot be edited');

select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03, not part of the thread
select tests.ok((select count(*) from networking.messages) = 0, 'third parties cannot read a thread');
rollback;

begin;
-- After the meeting is cancelled the thread closes for new messages.
update networking.meetings set status = 'cancelled' where request_id = '92000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'Still there?')$$,
  '42501', 'no new messages after the only meeting was cancelled');
rollback;

-- ==========================================================================================
-- 7. contacts by badge QR
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03 scans 01's badge
select set_config('tests.badge01', :'badge01', true);
select tests.ok(networking.save_contact_by_badge(current_setting('tests.badge01'), 'Met at the sample booth') is not null,
  'attendee saves a contact by scanning a badge');
select tests.ok((select count(*) from networking.contacts) = 1, 'owner sees their contact');
select tests.throws($$select networking.save_contact_by_badge('not-a-badge')$$, 'NW005', 'unknown badge code');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.contacts where owner_attendee_id = 'c0000000-0000-4000-8000-000000000003') = 0,
  'contacts (and private notes) are visible only to their owner');
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05 scans 06's badge (06 blocked 05)
select set_config('tests.badge06', :'badge06', true);
select tests.throws($$select networking.save_contact_by_badge(current_setting('tests.badge06'))$$, 'NW003',
  'cannot save a contact across a block');
rollback;

-- ==========================================================================================
-- 8. join_event
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000021'); -- invited as Sample Attendee 11
select tests.ok((select count(*) from networking.events) = 0, 'invited (not joined) user cannot see the event yet');
select tests.ok(networking.join_event(' expo2026 ') = 'c0000000-0000-4000-8000-000000000011',
  'join_event links the invited row by confirmed email (code is case-insensitive)');
select tests.ok((select status from networking.attendees where id = 'c0000000-0000-4000-8000-000000000011') = 'joined',
  'attendee row is now joined');
select tests.ok(networking.join_event('EXPO2026') = 'c0000000-0000-4000-8000-000000000011', 'join_event is idempotent');
select tests.throws($$select networking.join_event('NOPE1234')$$, 'NW005', 'unknown join code');
select tests.throws($$select networking.join_event('SUMMIT27')$$, 'NW006', 'cannot join a draft event');
select tests.throws($$update networking.attendees set status = 'removed' where id = 'c0000000-0000-4000-8000-000000000011'$$,
  '42501', 'attendee cannot change their own status');
update networking.attendees set bio = 'Sample bio' where id = 'c0000000-0000-4000-8000-000000000011';
select tests.ok((select bio from networking.attendees where id = 'c0000000-0000-4000-8000-000000000011') = 'Sample bio',
  'attendee can edit their own profile fields');
select tests.throws($$update networking.attendees set group_id = 'f0000000-0000-4000-8000-000000000003' where id = 'c0000000-0000-4000-8000-000000000011'$$,
  '42501', 'attendee cannot change their own group');
with u as (update networking.attendees set bio = 'x' where id = 'c0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'attendee cannot edit another attendee');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000004'); -- not invited to event 1
select tests.throws($$select networking.join_event('EXPO2026')$$, 'NW007', 'invite-only event rejects uninvited users');
reset role;
update networking.events set join_mode = 'open' where id = 'e0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000004');
select tests.ok(networking.join_event('EXPO2026') is not null, 'open event creates an attendee row on join');
rollback;

-- ==========================================================================================
-- 9. function-written tables and slot generation
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$insert into networking.meeting_participants (event_id, meeting_id, attendee_id, slot_id, status)
  select event_id, id, attendee_a, slot_id, 'scheduled' from networking.meetings limit 1$$,
  '42501', 'meeting_participants cannot be written by clients');
select tests.ok(networking.generate_slots('90000000-0000-4000-8000-000000000002') = 6, 'organizer regenerates slots idempotently');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select networking.generate_slots('90000000-0000-4000-8000-000000000002')$$, 'NW003',
  'attendees cannot generate slots');
rollback;

select 'done' as rls_tests;
