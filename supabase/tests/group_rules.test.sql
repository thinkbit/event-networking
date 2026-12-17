-- NET-03-2 Interests & intents (Complete): attendee groups, assigning attendees to them and the
-- group rules (who may request meetings with whom), enforced on the server.
-- Runs after rls_test.sql (which creates the tests.* helpers). Each block is rolled back.
--
-- Seed (supabase/seed.sql), event 1 = e...01 (open, org 1), event 2 = e...02 (org 2):
--   groups f...01 Buyer, f...02 Seller, f...03 Sponsor, f...04 Speaker (event 1), f...21 Delegate (event 2)
--   rules: buyer<->seller, buyer<->sponsor, buyer<->speaker, seller<->speaker (8 directional rows)
--   attendees (users b...(10+NN)): 01 buyer, 02 seller, 03 buyer, 04 seller, 05 sponsor, 07 speaker,
--   09 hidden. Org 1: owner b...01, staff b...02. Org 2 owner b...03.
--   Free slots on Dec 10: 11:00, 11:15, 11:30 (+08).

\set ON_ERROR_STOP 1
\set QUIET 1

select s.id as slot_1100 from networking.slots s where s.starts_at = '2026-12-10 11:00+08' \gset
select s.id as slot_1115 from networking.slots s where s.starts_at = '2026-12-10 11:15+08' \gset
select s.id as slot_1130 from networking.slots s where s.starts_at = '2026-12-10 11:30+08' \gset

-- ==========================================================================================
-- 1. The seed rules read correctly
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner
select tests.ok((select count(*) from networking.attendee_groups where event_id = 'e0000000-0000-4000-8000-000000000001') = 4,
  'organizers read the four seed groups');
select tests.ok((
  select array_agg(gf.name || '->' || gt.name order by gf.sort_order, gt.sort_order)
  from networking.group_rules r
  join networking.attendee_groups gf on gf.id = r.from_group_id
  join networking.attendee_groups gt on gt.id = r.to_group_id
  where r.event_id = 'e0000000-0000-4000-8000-000000000001'
) = array['Buyer->Seller', 'Buyer->Sponsor', 'Buyer->Speaker', 'Seller->Buyer', 'Seller->Speaker',
          'Sponsor->Buyer', 'Speaker->Buyer', 'Speaker->Seller'],
  'the seed rules are buyer<->seller, buyer<->sponsor, buyer<->speaker, seller<->speaker');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01
select tests.ok((select count(*) from networking.group_rules where event_id = 'e0000000-0000-4000-8000-000000000001') = 8,
  'attendees read their event''s group rules');
select tests.ok((select count(*) from networking.attendee_groups where event_id = 'e0000000-0000-4000-8000-000000000002') = 0,
  'attendees do not see the groups of an event they have not joined');
rollback;

-- ==========================================================================================
-- 2. Owners/admins create, rename and delete groups; others cannot
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner (staff cannot: bug #90, group_setup_owner_admin.test.sql)
insert into networking.attendee_groups (id, event_id, name, sort_order)
values ('f0000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000001', '  Media   partner ', 5);
select tests.ok((select name from networking.attendee_groups where id = 'f0000000-0000-4000-8000-0000000000a1') = 'Media partner',
  'the owner creates a group; the name is trimmed and inner spaces collapsed');
select tests.throws($$insert into networking.attendee_groups (event_id, name) values ('e0000000-0000-4000-8000-000000000001', ' BUYER ')$$,
  '23505', 'group names are unique within the event (case and spaces ignored)');
select tests.throws($$insert into networking.attendee_groups (event_id, name) values ('e0000000-0000-4000-8000-000000000001', '   ')$$,
  '23514', 'a group needs a name');
update networking.attendee_groups set name = 'Press' where id = 'f0000000-0000-4000-8000-0000000000a1';
select tests.ok((select name from networking.attendee_groups where id = 'f0000000-0000-4000-8000-0000000000a1') = 'Press',
  'the owner renames a group');
select tests.throws($$update networking.attendee_groups set name = 'seller' where id = 'f0000000-0000-4000-8000-0000000000a1'$$,
  '23505', 'a group cannot be renamed to a name used in the event');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner
-- NET-03-3: a group with attendees cannot be deleted (see group_delete_guard.test.sql); once its
-- members are moved out, it can, and its rules go with it.
update networking.attendees set group_id = null where group_id = 'f0000000-0000-4000-8000-000000000003'; -- Sponsor members
delete from networking.attendee_groups where id = 'f0000000-0000-4000-8000-000000000003'; -- Sponsor
select tests.ok((select count(*) from networking.group_rules where from_group_id = 'f0000000-0000-4000-8000-000000000003'
                  or to_group_id = 'f0000000-0000-4000-8000-000000000003') = 0,
  'deleting an empty group removes its rules');
select tests.ok((select group_id is null from networking.attendees where id = 'c0000000-0000-4000-8000-000000000005'),
  'the members moved out of the group stay in the event without a group');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.throws($$insert into networking.attendee_groups (event_id, name) values ('e0000000-0000-4000-8000-000000000001', 'Sample Intruder')$$,
  '42501', 'an organizer of another org cannot add groups to event 1');
select tests.throws($$insert into networking.group_rules (event_id, from_group_id, to_group_id) values ('e0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001')$$,
  '42501', 'an organizer of another org cannot add rules to event 1');
with d as (delete from networking.group_rules where event_id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from d) = 0, 'an organizer of another org cannot delete event 1 rules');
with u as (update networking.attendees set group_id = null where event_id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'an organizer of another org cannot change event 1 assignments');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01
select tests.throws($$insert into networking.attendee_groups (event_id, name) values ('e0000000-0000-4000-8000-000000000001', 'Sample Group')$$,
  '42501', 'attendees cannot create groups');
select tests.throws($$insert into networking.group_rules (event_id, from_group_id, to_group_id) values ('e0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001')$$,
  '42501', 'attendees cannot add group rules');
with d as (delete from networking.group_rules returning 1)
select tests.ok((select count(*) from d) = 0, 'attendees cannot delete group rules');
with u as (update networking.attendee_groups set name = 'Changed' returning 1)
select tests.ok((select count(*) from u) = 0, 'attendees cannot rename groups');
select tests.throws($$update networking.attendees set group_id = 'f0000000-0000-4000-8000-000000000002' where id = 'c0000000-0000-4000-8000-000000000001'$$,
  '42501', 'attendees cannot move themselves to another group');
rollback;

-- ==========================================================================================
-- 3. Organizers assign attendees to groups, one group each
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
update networking.attendees set group_id = 'f0000000-0000-4000-8000-000000000004' where id = 'c0000000-0000-4000-8000-000000000003';
select tests.ok((select group_id = 'f0000000-0000-4000-8000-000000000004' from networking.attendees where id = 'c0000000-0000-4000-8000-000000000003'),
  'staff moves an attendee to another group (the old one is replaced: one group each)');
update networking.attendees set group_id = null where id = 'c0000000-0000-4000-8000-000000000003';
select tests.ok((select group_id is null from networking.attendees where id = 'c0000000-0000-4000-8000-000000000003'),
  'staff removes an attendee from their group');
select tests.throws($$update networking.attendees set group_id = 'f0000000-0000-4000-8000-000000000021' where id = 'c0000000-0000-4000-8000-000000000003'$$,
  '23503', 'a group of another event cannot be assigned (composite foreign key)');
rollback;

-- ==========================================================================================
-- 4. A request the rules do not allow fails with NW003, through the RPC and directly
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 buyer
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000003', '$$ || :'slot_1100' || $$', 'x')$$,
  'NW003', 'RPC: buyer -> buyer has no rule (NW003)');
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', '$$ || :'slot_1100' || $$')$$,
  'NW003', 'direct insert: buyer -> buyer has no rule (NW003)');
select tests.ok(not networking.group_rule_forbids_request('c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000004'),
  'group_rule_forbids_request() answers nothing about someone else''s row');
select tests.ok(not networking.group_rule_forbids_request('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000009'),
  'group_rule_forbids_request() answers nothing about a hidden attendee');
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000004', '$$ || :'slot_1100' || $$')$$,
  '42501', 'a request in someone else''s name is still a plain RLS refusal');
insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', :'slot_1100');
select tests.ok((select count(*) from networking.meeting_requests where from_attendee_id = 'c0000000-0000-4000-8000-000000000001'
                 and to_attendee_id = 'c0000000-0000-4000-8000-000000000004' and status = 'pending') = 1,
  'direct insert: buyer -> seller is allowed');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 seller
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000005', '$$ || :'slot_1100' || $$', 'x')$$,
  'NW003', 'RPC: seller -> sponsor has no rule (NW003)');
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000004', '$$ || :'slot_1100' || $$')$$,
  'NW003', 'direct insert: seller -> seller has no rule (NW003)');
select tests.ok(not networking.can_request_meeting('c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000005'),
  'can_request_meeting() is false for seller -> sponsor (the profile hides Request meeting)');
select tests.ok(networking.can_request_meeting('c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000007'),
  'can_request_meeting() is true for seller -> speaker (the profile shows Request meeting)');
rollback;

-- An attendee without a group cannot request or be requested once the event has rules.
begin;
update networking.attendees set group_id = null where id = 'c0000000-0000-4000-8000-000000000004';
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 buyer
select tests.throws($$insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', '$$ || :'slot_1100' || $$')$$,
  'NW003', 'a person without a group cannot be requested when the event has rules (NW003)');
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04, now without a group
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000001', '$$ || :'slot_1100' || $$', 'x')$$,
  'NW003', 'a person without a group cannot send requests when the event has rules (NW003)');
rollback;

-- ==========================================================================================
-- 5. A changed rule applies at once to new requests; pending requests stay
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 buyer asks 04 seller
select networking.request_meeting('c0000000-0000-4000-8000-000000000004', :'slot_1100', 'Sample pending request') as pending_id \gset
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner removes buyer -> seller
delete from networking.group_rules
where event_id = 'e0000000-0000-4000-8000-000000000001'
  and from_group_id = 'f0000000-0000-4000-8000-000000000001' and to_group_id = 'f0000000-0000-4000-8000-000000000002';
select tests.ok((select status from networking.meeting_requests where id = :'pending_id') = 'pending',
  'removing a rule does not remove or change a pending request');
select tests.ok((select status from networking.meeting_requests where id = '92000000-0000-4000-8000-000000000001') is not null,
  'seed requests between buyer and seller are still there');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 buyer
select tests.ok(not networking.can_request_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002'),
  'right after the change, buyer -> seller is no longer allowed');
select tests.throws($$select networking.request_meeting('c0000000-0000-4000-8000-000000000002', '$$ || :'slot_1115' || $$', 'x')$$,
  'NW003', 'a new buyer -> seller request now fails with NW003');
select tests.ok(exists (select 1 from networking.meeting_requests where id = :'pending_id'),
  'the sender still sees their pending request');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 seller -> 01 buyer is still allowed
select tests.ok(networking.can_request_meeting('c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001'),
  'rules are directional: seller -> buyer is still allowed');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner allows buyer -> buyer
insert into networking.group_rules (event_id, from_group_id, to_group_id)
values ('e0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001');
select tests.throws($$insert into networking.group_rules (event_id, from_group_id, to_group_id) values ('e0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001')$$,
  '23505', 'a rule cannot be added twice');
select tests.throws($$insert into networking.group_rules (event_id, from_group_id, to_group_id) values ('e0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000021')$$,
  '23503', 'a rule cannot point to a group of another event');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 buyer
select networking.request_meeting('c0000000-0000-4000-8000-000000000003', :'slot_1130', 'x') is not null as ok_new_rule \gset
select tests.ok(:'ok_new_rule', 'a new buyer -> buyer rule applies at once to new requests');
rollback;

-- No rules at all: every pair may meet.
begin;
delete from networking.group_rules where event_id = 'e0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 seller -> 04 seller
insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000004', :'slot_1130');
select tests.ok((select count(*) from networking.meeting_requests where from_attendee_id = 'c0000000-0000-4000-8000-000000000002'
                 and to_attendee_id = 'c0000000-0000-4000-8000-000000000004') = 1,
  'an event without rules lets every pair request (seller -> seller)');
rollback;

-- The helper is not open to anon.
begin;
select tests.login_anon();
select tests.throws($$select networking.group_rule_forbids_request('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003')$$,
  '42501', 'anon cannot call group_rule_forbids_request()');
rollback;
