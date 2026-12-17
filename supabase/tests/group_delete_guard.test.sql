-- NET-03-3 Interests & intents (Test): a group that still has attendees cannot be deleted (NW019).
-- Runs after rls_test.sql (which creates the tests.* helpers). Each block is rolled back.
--
-- Seed (supabase/seed.sql): event 1 = e...01 (org 1), event 2 = e...02 (org 2); groups f...01 Buyer,
-- f...02 Seller, f...03 Sponsor, f...04 Speaker (event 1), f...21 Delegate (event 2).
-- Org 1: owner b...01, staff b...02. Org 2 owner b...03. Attendee 01 = c...01 (user b...11, buyer),
-- 05 = c...05 (sponsor), 11 = c...11 (invited buyer), 12 = c...12 (invited seller).

\set ON_ERROR_STOP 1
\set QUIET 1

-- ==========================================================================================
-- 1. A group with attendees is refused (NW019) and nothing changes
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner
select tests.throws($$delete from networking.attendee_groups where id = 'f0000000-0000-4000-8000-000000000003'$$,
  'NW019', 'the owner cannot delete a group that still has joined attendees (Sponsor)');
select tests.ok(exists (select 1 from networking.attendee_groups where id = 'f0000000-0000-4000-8000-000000000003'),
  'the refused group is still there');
select tests.ok((select group_id from networking.attendees where id = 'c0000000-0000-4000-8000-000000000005') = 'f0000000-0000-4000-8000-000000000003',
  'its members still have the group');
select tests.ok((select count(*) from networking.group_rules where from_group_id = 'f0000000-0000-4000-8000-000000000003'
                  or to_group_id = 'f0000000-0000-4000-8000-000000000003') = 2,
  'its rules are untouched');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
-- Bug #90: groups are owner/admin setup, so staff delete nothing (no row, no error) whatever the group holds.
with d as (delete from networking.attendee_groups where id = 'f0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from d) = 0, 'staff cannot delete a group (Buyer): nothing is deleted');
rollback;

-- Invited attendees count too.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
insert into networking.attendee_groups (id, event_id, name) values ('f0000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000001', 'Media');
update networking.attendees set group_id = 'f0000000-0000-4000-8000-0000000000a1' where id = 'c0000000-0000-4000-8000-000000000011'; -- invited
select tests.throws($$delete from networking.attendee_groups where id = 'f0000000-0000-4000-8000-0000000000a1'$$,
  'NW019', 'a group whose only member is invited cannot be deleted');
rollback;

-- ==========================================================================================
-- 2. An empty group, or one that was emptied, can be deleted
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
insert into networking.attendee_groups (id, event_id, name) values ('f0000000-0000-4000-8000-0000000000a2', 'e0000000-0000-4000-8000-000000000001', 'Media');
delete from networking.attendee_groups where id = 'f0000000-0000-4000-8000-0000000000a2';
select tests.ok(not exists (select 1 from networking.attendee_groups where id = 'f0000000-0000-4000-8000-0000000000a2'),
  'an empty group can be deleted');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- staff may still move people out of a group
update networking.attendees set group_id = null where group_id = 'f0000000-0000-4000-8000-000000000003';
select tests.login('b0000000-0000-4000-8000-000000000001'); -- the owner deletes it (bug #90: staff cannot)
delete from networking.attendee_groups where id = 'f0000000-0000-4000-8000-000000000003';
select tests.ok(not exists (select 1 from networking.attendee_groups where id = 'f0000000-0000-4000-8000-000000000003'),
  'after its members were moved out, the group can be deleted');
select tests.ok((select count(*) from networking.group_rules where from_group_id = 'f0000000-0000-4000-8000-000000000003'
                  or to_group_id = 'f0000000-0000-4000-8000-000000000003') = 0,
  'and its rules go with it');
rollback;

-- Removed attendees do not block (they are not listed, so nobody could move them by hand).
begin;
update networking.attendees set status = 'removed' where group_id = 'f0000000-0000-4000-8000-000000000003';
select tests.login('b0000000-0000-4000-8000-000000000001');
delete from networking.attendee_groups where id = 'f0000000-0000-4000-8000-000000000003';
select tests.ok(not exists (select 1 from networking.attendee_groups where id = 'f0000000-0000-4000-8000-000000000003'),
  'a group whose only members were removed from the event can be deleted');
rollback;

-- ==========================================================================================
-- 3. Deleting a whole event or organization still works (the cascade is not blocked)
-- ==========================================================================================
begin;
delete from networking.events where id = 'e0000000-0000-4000-8000-000000000002'; -- Delegate group has two invited attendees
select tests.ok(not exists (select 1 from networking.attendee_groups where event_id = 'e0000000-0000-4000-8000-000000000002')
                and not exists (select 1 from networking.attendees where event_id = 'e0000000-0000-4000-8000-000000000002'),
  'deleting an event removes its groups and attendees even when the groups have members');
rollback;

begin;
delete from networking.organizations where id = 'a0000000-0000-4000-8000-000000000002';
select tests.ok(not exists (select 1 from networking.attendee_groups where id = 'f0000000-0000-4000-8000-000000000021'),
  'deleting an organization removes its events'' groups even when they have members');
rollback;

-- ==========================================================================================
-- 4. The guard does not leak: others still get a plain "nothing deleted" or a refusal
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
with d as (delete from networking.attendee_groups where id = 'f0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from d) = 0, 'an organizer of another org gets no error and no row (cannot tell if the group has people)');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01
with d as (delete from networking.attendee_groups returning 1)
select tests.ok((select count(*) from d) = 0, 'an attendee deletes nothing and learns nothing');
select tests.throws($$select networking.attendee_groups_block_delete()$$, '42501', 'the guard function is not callable by signed-in users');
rollback;
