-- NET-01-1: events CRUD, status lifecycle (draft -> open -> closed), staff read-only on events,
-- cross-org isolation, and organizer roles (add_org_role, change, remove, last owner kept).
-- Runs after rls_test.sql; uses its tests.* helpers.
--   org 1 = a...01 (owner b...01, staff b...02), org 2 = a...02 (owner b...03)
--   event 1 = e...01 (org 1, open), event 2 = e...02 (org 2, draft)
--   b...11 = attendee01@example.ph, b...12 = attendee02@example.ph (not organizers)

\set ON_ERROR_STOP 1
\set QUIET 1

-- Owner creates an event: draft, Asia/Manila by default, and it is listed for the org.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
insert into networking.events (org_id, name, slug, starts_on, ends_on, venue, description)
values ('a0000000-0000-4000-8000-000000000001', 'Sample Product Day', 'sample-product-day', '2027-02-01', '2027-02-02',
        'Sample Hall A', 'A sample event.');
select tests.ok((select status = 'draft' and time_zone = 'Asia/Manila' from networking.events where slug = 'sample-product-day'),
  'a new event starts as draft in Asia/Manila');
select tests.ok((select count(*) from networking.events where org_id = 'a0000000-0000-4000-8000-000000000001') = 2,
  'the new event is listed with the org''s other events');
select tests.throws($$insert into networking.events (org_id, name, slug, starts_on, ends_on) values ('a0000000-0000-4000-8000-000000000001', 'Sample Bad Dates', 'sample-bad-dates', '2027-02-02', '2027-02-01')$$,
  '23514', 'an end date before the start date is rejected');
select tests.throws($$insert into networking.events (org_id, name, slug, starts_on, ends_on) values ('a0000000-0000-4000-8000-000000000001', '   ', 'sample-blank', '2027-02-01', '2027-02-01')$$,
  '23514', 'a blank event name is rejected');
select tests.throws($$insert into networking.events (org_id, name, slug, starts_on, ends_on, time_zone) values ('a0000000-0000-4000-8000-000000000001', 'Sample TZ', 'sample-tz', '2027-02-01', '2027-02-01', 'Mars/Olympus')$$,
  '22023', 'an unknown time zone is rejected');
select tests.ok((select count(*) from networking.events where org_id = 'a0000000-0000-4000-8000-000000000001') = 2,
  'rejected events are not created');
rollback;

-- Status lifecycle: draft -> open -> closed, nothing else.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
insert into networking.events (id, org_id, name, slug, starts_on, ends_on)
values ('e1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Sample Lifecycle', 'sample-lifecycle', '2027-03-01', '2027-03-01');
select tests.throws($$update networking.events set status = 'closed' where id = 'e1000000-0000-4000-8000-000000000001'$$,
  'NW004', 'draft cannot jump to closed');
update networking.events set status = 'open' where id = 'e1000000-0000-4000-8000-000000000001';
select tests.ok((select status from networking.events where id = 'e1000000-0000-4000-8000-000000000001') = 'open', 'owner opens a draft event');
select tests.throws($$update networking.events set status = 'draft' where id = 'e1000000-0000-4000-8000-000000000001'$$,
  'NW004', 'an open event cannot go back to draft');
update networking.events set status = 'closed' where id = 'e1000000-0000-4000-8000-000000000001';
select tests.ok((select status from networking.events where id = 'e1000000-0000-4000-8000-000000000001') = 'closed', 'owner closes an open event');
select tests.throws($$update networking.events set status = 'open' where id = 'e1000000-0000-4000-8000-000000000001'$$,
  'NW004', 'a closed event cannot reopen');
update networking.events set venue = 'Sample Hall B' where id = 'e1000000-0000-4000-8000-000000000001';
select tests.ok((select venue from networking.events where id = 'e1000000-0000-4000-8000-000000000001') = 'Sample Hall B',
  'editing other fields does not touch the status rule');
rollback;

-- Staff: view only.
begin;
select tests.login('b0000000-0000-4000-8000-000000000002');
select tests.ok((select count(*) from networking.events where id = 'e0000000-0000-4000-8000-000000000001') = 1, 'staff can view their org''s event');
with u as (update networking.events set status = 'closed' where id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'staff cannot change an event''s status');
with u as (update networking.events set name = 'Changed by staff' where id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'staff cannot edit an event');
with d as (delete from networking.events where id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from d) = 0, 'staff cannot delete an event');
select tests.throws($$select networking.add_org_role('a0000000-0000-4000-8000-000000000001', 'attendee01@example.ph', 'staff')$$,
  'NW003', 'staff cannot add organizers');
rollback;

-- Cross-org: Org 1 cannot read or change Org 2's event by id, and lists never mix.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from networking.events where id = 'e0000000-0000-4000-8000-000000000002') = 0,
  'org 1 owner gets nothing for an org 2 event id');
select tests.ok((select count(*) from networking.events where org_id = 'a0000000-0000-4000-8000-000000000002') = 0,
  'org 2 events never appear in org 1 lists');
with u as (update networking.events set status = 'open' where id = 'e0000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from u) = 0, 'org 1 owner cannot open an org 2 event');
select tests.throws($$select networking.add_org_role('a0000000-0000-4000-8000-000000000002', 'attendee01@example.ph', 'owner')$$,
  'NW003', 'org 1 owner cannot add organizers to org 2');
select tests.ok((select count(*) from networking.org_roles where org_id = 'a0000000-0000-4000-8000-000000000002') = 0,
  'org 1 owner cannot list org 2 organizers');
rollback;

-- Organizer roles: owners add owner/admin/staff; admins add admin/staff; errors are clear.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.add_org_role('a0000000-0000-4000-8000-000000000001', '  Attendee01@Example.PH ', 'admin') as admin_role \gset
select tests.ok((select role from networking.org_roles where id = :'admin_role') = 'admin', 'owner adds an admin by email (case-insensitive)');
select tests.throws($$select networking.add_org_role('a0000000-0000-4000-8000-000000000001', 'attendee01@example.ph', 'staff')$$,
  '23505', 'adding the same person twice is rejected');
select tests.throws($$select networking.add_org_role('a0000000-0000-4000-8000-000000000001', 'nobody@example.com', 'staff')$$,
  'NW005', 'an email without an account is rejected');
select tests.throws($$select networking.add_org_role('a0000000-0000-4000-8000-000000000001', 'attendee02@example.ph', 'boss')$$,
  '22023', 'an unknown role is rejected');

select tests.login('b0000000-0000-4000-8000-000000000011'); -- now an org 1 admin
insert into networking.events (id, org_id, name, slug, starts_on, ends_on)
values ('e1000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'Sample Admin Event', 'sample-admin-event', '2027-04-01', '2027-04-02');
update networking.events set status = 'open' where id = 'e1000000-0000-4000-8000-000000000002';
select tests.ok((select status from networking.events where id = 'e1000000-0000-4000-8000-000000000002') = 'open',
  'an admin creates and opens an event');
select tests.throws($$select networking.add_org_role('a0000000-0000-4000-8000-000000000001', 'attendee02@example.ph', 'owner')$$,
  'NW003', 'an admin cannot grant the owner role');
select networking.add_org_role('a0000000-0000-4000-8000-000000000001', 'attendee02@example.ph', 'staff') as staff_role \gset
select tests.ok((select role from networking.org_roles where id = :'staff_role') = 'staff', 'an admin adds staff');
with d as (delete from networking.org_roles where profile_id = 'b0000000-0000-4000-8000-000000000001' and org_id = 'a0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from d) = 0, 'an admin cannot remove an owner');

-- Last owner is kept; with a second owner, the first can be removed.
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$delete from networking.org_roles where profile_id = 'b0000000-0000-4000-8000-000000000001' and org_id = 'a0000000-0000-4000-8000-000000000001'$$,
  '23514', 'removing the last owner fails');
select tests.throws($$update networking.org_roles set role = 'admin' where profile_id = 'b0000000-0000-4000-8000-000000000001' and org_id = 'a0000000-0000-4000-8000-000000000001'$$,
  '23514', 'demoting the last owner fails');
update networking.org_roles set role = 'owner' where id = :'staff_role';
select tests.ok((select role from networking.org_roles where id = :'staff_role') = 'owner', 'owner promotes staff to owner');
with d as (delete from networking.org_roles where id = :'admin_role' returning 1)
select tests.ok((select count(*) from d) = 1, 'owner removes an admin');
with d as (delete from networking.org_roles where profile_id = 'b0000000-0000-4000-8000-000000000001' and org_id = 'a0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from d) = 1, 'with a second owner, an owner can be removed');
rollback;

-- anon cannot call add_org_role.
begin;
select tests.login_anon();
select tests.throws($$select networking.add_org_role('a0000000-0000-4000-8000-000000000001', 'attendee01@example.ph', 'staff')$$,
  '42501', 'anon cannot call add_org_role');
rollback;

select 'done' as events_organizers_tests;

-- #89: owners and admins create events with `insert ... returning` (what supabase-js
-- `.insert().select("id")` sends); the SELECT policy must accept the new row.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
with i as (
  insert into networking.events (org_id, name, slug, starts_on, ends_on)
  values ('a0000000-0000-4000-8000-000000000001', 'Sample Returning Expo', 'sample-returning-expo', '2027-04-01', '2027-04-01')
  returning id
)
select tests.ok((select count(*) from i) = 1, 'owner creates an event with insert ... returning id');
select tests.throws($$insert into networking.events (org_id, name, slug, starts_on, ends_on) values ('a0000000-0000-4000-8000-000000000002', 'Sample Other Org', 'sample-other-org', '2027-04-01', '2027-04-01') returning id$$,
  '42501', 'an owner still cannot create (or read back) an event in another org');
rollback;

begin;
insert into networking.org_roles (org_id, profile_id, role)
values ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000011', 'admin');
select tests.login('b0000000-0000-4000-8000-000000000011');
with i as (
  insert into networking.events (org_id, name, slug, starts_on, ends_on)
  values ('a0000000-0000-4000-8000-000000000001', 'Sample Admin Expo', 'sample-admin-expo', '2027-04-02', '2027-04-02')
  returning id
)
select tests.ok((select count(*) from i) = 1, 'admin creates an event with insert ... returning id');
rollback;

-- Read access is unchanged: staff see their org's events, other orgs and non-members see nothing.
begin;
select tests.login('b0000000-0000-4000-8000-000000000002');
select tests.ok((select count(*) from networking.events where org_id = 'a0000000-0000-4000-8000-000000000002') = 0,
  'org 1 staff cannot read org 2 events');
rollback;
