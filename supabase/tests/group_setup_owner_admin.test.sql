-- Bug #90 (NET-E2E-B02): group rules and groups are event setup, for owners and admins only.
-- Staff (and everyone else) may still read them; staff may still put attendees in a group.
-- Runs after rls_test.sql (which creates the tests.* helpers). Each block is rolled back.
--
-- Seed (supabase/seed.sql): event 1 = e...01 (org 1); groups f...01 Buyer, f...02 Seller,
-- f...03 Sponsor, f...04 Speaker. Org 1: owner b...01, staff b...02. Rule Buyer -> Seller exists.
-- Attendee 01 = c...01 (buyer). b...12 is made an admin of org 1 inside the blocks that need one.

\set ON_ERROR_STOP 1
\set QUIET 1

-- ==========================================================================================
-- 1. Staff can read groups and rules but cannot change them
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
select tests.ok((select count(*) from networking.group_rules where event_id = 'e0000000-0000-4000-8000-000000000001') > 0,
  'staff can read the event''s group rules');
select tests.ok((select count(*) from networking.attendee_groups where event_id = 'e0000000-0000-4000-8000-000000000001') = 4,
  'staff can read the event''s groups');
select tests.ok(not networking.can_configure_event('e0000000-0000-4000-8000-000000000001'),
  'can_configure_event() is false for staff');
select tests.ok(networking.can_manage_event('e0000000-0000-4000-8000-000000000001'),
  'can_manage_event() is still true for staff (event day work)');

-- Unticking "Buyer may request meetings with Seller" (the journey step of the bug).
with d as (
  delete from networking.group_rules
  where event_id = 'e0000000-0000-4000-8000-000000000001'
    and from_group_id = 'f0000000-0000-4000-8000-000000000001' and to_group_id = 'f0000000-0000-4000-8000-000000000002'
  returning 1)
select tests.ok((select count(*) from d) = 0, 'staff cannot delete a group rule');
select tests.throws($$insert into networking.group_rules (event_id, from_group_id, to_group_id) values ('e0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001')$$,
  '42501', 'staff cannot add a group rule');
with u as (
  update networking.group_rules set to_group_id = 'f0000000-0000-4000-8000-000000000001'
  where event_id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'staff cannot change a group rule');

-- Groups: a delete would cascade to the rules, a rename changes what they mean.
select tests.throws($$insert into networking.attendee_groups (event_id, name) values ('e0000000-0000-4000-8000-000000000001', 'Sample Press')$$,
  '42501', 'staff cannot create a group');
with u as (update networking.attendee_groups set name = 'Sample Renamed' where event_id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'staff cannot rename or reorder groups');
update networking.attendees set group_id = null where group_id = 'f0000000-0000-4000-8000-000000000004'; -- empty Speaker
with d as (delete from networking.attendee_groups where id = 'f0000000-0000-4000-8000-000000000004' returning 1)
select tests.ok((select count(*) from d) = 0, 'staff cannot delete even an empty group (its rules would go with it)');

-- Assigning people stays open to staff.
with u as (update networking.attendees set group_id = 'f0000000-0000-4000-8000-000000000002'
           where id = 'c0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 1, 'staff may still put an attendee in another group');
rollback;

-- Nothing changed for staff, seen as the owner.
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- staff tries
delete from networking.group_rules where event_id = 'e0000000-0000-4000-8000-000000000001';
delete from networking.attendee_groups where event_id = 'e0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000001'); -- owner checks
select tests.ok(exists (select 1 from networking.group_rules
                        where event_id = 'e0000000-0000-4000-8000-000000000001'
                          and from_group_id = 'f0000000-0000-4000-8000-000000000001'
                          and to_group_id = 'f0000000-0000-4000-8000-000000000002'),
  'after staff''s attempts the Buyer -> Seller rule is still there');
select tests.ok((select count(*) from networking.attendee_groups where event_id = 'e0000000-0000-4000-8000-000000000001') = 4,
  'after staff''s attempts all four groups are still there');
rollback;

-- ==========================================================================================
-- 2. Owners and admins can change groups and rules
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner
select tests.ok(networking.can_configure_event('e0000000-0000-4000-8000-000000000001'), 'can_configure_event() is true for the owner');
with d as (
  delete from networking.group_rules
  where event_id = 'e0000000-0000-4000-8000-000000000001'
    and from_group_id = 'f0000000-0000-4000-8000-000000000001' and to_group_id = 'f0000000-0000-4000-8000-000000000002'
  returning 1)
select tests.ok((select count(*) from d) = 1, 'the owner removes a group rule');
insert into networking.group_rules (event_id, from_group_id, to_group_id)
values ('e0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000002');
select tests.ok(true, 'the owner adds a group rule');
rollback;

begin;
insert into networking.org_roles (org_id, profile_id, role)
  values ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000012', 'admin');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- org 1 admin
select tests.ok(networking.can_configure_event('e0000000-0000-4000-8000-000000000001'), 'can_configure_event() is true for an admin');
insert into networking.group_rules (event_id, from_group_id, to_group_id)
values ('e0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001');
select tests.ok(true, 'an admin adds a group rule');
insert into networking.attendee_groups (id, event_id, name)
values ('f0000000-0000-4000-8000-0000000000b1', 'e0000000-0000-4000-8000-000000000001', 'Sample Press');
with u as (update networking.attendee_groups set name = 'Sample Media' where id = 'f0000000-0000-4000-8000-0000000000b1' returning 1)
select tests.ok((select count(*) from u) = 1, 'an admin creates and renames a group');
with d as (delete from networking.attendee_groups where id = 'f0000000-0000-4000-8000-0000000000b1' returning 1)
select tests.ok((select count(*) from d) = 1, 'an admin deletes an empty group');
rollback;

-- ==========================================================================================
-- 3. The helper answers only about the caller
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.ok(not networking.can_configure_event('e0000000-0000-4000-8000-000000000001'),
  'can_configure_event() is false for an owner of another organization');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01
select tests.ok(not networking.can_configure_event('e0000000-0000-4000-8000-000000000001'),
  'can_configure_event() is false for an attendee');
select tests.login_anon();
select tests.throws($$select networking.can_configure_event('e0000000-0000-4000-8000-000000000001')$$,
  '42501', 'anon cannot call can_configure_event()');
rollback;
