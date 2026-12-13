-- NET-03-3 Interests & intents (Test): who reaches which tag, category, group and rule rows; the
-- group-rule matrix of can_request_meeting(); and what an attendee can attach through the API.
-- Runs after rls_test.sql (which creates the tests.* helpers). Each block is rolled back.
--
-- Seed (supabase/seed.sql): event 1 = e...01 (open, org 1), event 2 = e...02 (draft, org 2).
--   Org 1 owner b...01, staff b...02; org 2 owner b...03; platform admin b...04.
--   Event 1: categories d0...01 Industry, d0...02 Topic; 10 tags d1...01-05, d1...11-15; groups
--   f...01 Buyer, f...02 Seller, f...03 Sponsor, f...04 Speaker; 8 directional rules.
--   Event 2: group f...21 Delegate, no tags, no rules.
--   Attendees (user b...(10+NN)): 01 buyer, 02 seller, 03 buyer, 04 seller, 05 sponsor, 06 buyer,
--   07 speaker, 08 seller (visibility matches), 09 buyer (hidden), 10 sponsor.

\set ON_ERROR_STOP 1
\set QUIET 1

-- ==========================================================================================
-- 1. Attendees read their event's setup but cannot create or change any of it
-- ==========================================================================================
begin;
-- Something in event 2 that no event 1 person may reach.
insert into networking.tag_categories (id, event_id, name) values ('d0000000-0000-4000-8000-0000000000e2', 'e0000000-0000-4000-8000-000000000002', 'Other event category');
insert into networking.tags (id, event_id, category_id, name) values ('d1000000-0000-4000-8000-0000000000e2', 'e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-0000000000e2', 'Other event tag');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01 (joined event 1 only)
select tests.ok((select count(*) from networking.tags where event_id = 'e0000000-0000-4000-8000-000000000001') = 10
                and (select count(*) from networking.tag_categories where event_id = 'e0000000-0000-4000-8000-000000000001') = 2
                and (select count(*) from networking.attendee_groups where event_id = 'e0000000-0000-4000-8000-000000000001') = 4
                and (select count(*) from networking.group_rules where event_id = 'e0000000-0000-4000-8000-000000000001') = 8,
  'an attendee reads their event''s 10 tags, 2 categories, 4 groups and 8 rules');
select tests.ok((select count(*) from networking.tags where event_id = 'e0000000-0000-4000-8000-000000000002') = 0
                and (select count(*) from networking.tag_categories where event_id = 'e0000000-0000-4000-8000-000000000002') = 0
                and (select count(*) from networking.attendee_groups where event_id = 'e0000000-0000-4000-8000-000000000002') = 0
                and (select count(*) from networking.group_rules where event_id = 'e0000000-0000-4000-8000-000000000002') = 0,
  'an attendee reads nothing of an event they have not joined');
select tests.throws($$insert into networking.tags (event_id, category_id, name) values ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Sample Tag')$$,
  '42501', 'attendees cannot create tags');
select tests.throws($$insert into networking.tag_categories (event_id, name) values ('e0000000-0000-4000-8000-000000000001', 'Sample Category')$$,
  '42501', 'attendees cannot create categories');
select tests.throws($$insert into networking.attendee_groups (event_id, name) values ('e0000000-0000-4000-8000-000000000001', 'Sample Group')$$,
  '42501', 'attendees cannot create groups');
select tests.throws($$insert into networking.group_rules (event_id, from_group_id, to_group_id) values ('e0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000003', 'f0000000-0000-4000-8000-000000000003')$$,
  '42501', 'attendees cannot create group rules (a sponsor allowing sponsors)');
with u as (update networking.tags set name = 'Changed', archived_at = now() returning 1)
select tests.ok((select count(*) from u) = 0, 'attendees cannot rename or archive tags');
with u as (update networking.tag_categories set name = 'Changed' returning 1)
select tests.ok((select count(*) from u) = 0, 'attendees cannot rename categories');
with u as (update networking.attendee_groups set name = 'Changed' returning 1)
select tests.ok((select count(*) from u) = 0, 'attendees cannot rename groups');
with u as (update networking.group_rules set to_group_id = from_group_id returning 1)
select tests.ok((select count(*) from u) = 0, 'attendees cannot rewrite group rules');
with d as (delete from networking.tags returning 1)
select tests.ok((select count(*) from d) = 0, 'attendees cannot delete tags');
with d as (delete from networking.tag_categories returning 1)
select tests.ok((select count(*) from d) = 0, 'attendees cannot delete categories');
with d as (delete from networking.attendee_groups returning 1)
select tests.ok((select count(*) from d) = 0, 'attendees cannot delete groups');
with d as (delete from networking.group_rules returning 1)
select tests.ok((select count(*) from d) = 0, 'attendees cannot delete group rules');
select tests.ok((select count(*) from networking.tags) = 10 and (select count(*) from networking.group_rules) = 8,
  'nothing was changed');
rollback;

-- ==========================================================================================
-- 2. Organizers of another organization neither read nor edit them (both directions)
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.ok((select count(*) from networking.tags where event_id = 'e0000000-0000-4000-8000-000000000001') = 0
                and (select count(*) from networking.tag_categories where event_id = 'e0000000-0000-4000-8000-000000000001') = 0
                and (select count(*) from networking.attendee_groups where event_id = 'e0000000-0000-4000-8000-000000000001') = 0
                and (select count(*) from networking.group_rules where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  'an org 2 organizer reads no tag, category, group or rule of an org 1 event');
select tests.ok((select count(*) from networking.attendee_groups where event_id = 'e0000000-0000-4000-8000-000000000002') = 1,
  'an org 2 organizer reads their own event''s group (the check above is not just an empty database)');
select tests.throws($$insert into networking.tags (event_id, category_id, name) values ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Sample Intrusion')$$,
  '42501', 'an org 2 organizer cannot add tags to an org 1 event');
select tests.throws($$insert into networking.tag_categories (event_id, name) values ('e0000000-0000-4000-8000-000000000001', 'Sample Intrusion')$$,
  '42501', 'an org 2 organizer cannot add categories to an org 1 event');
select tests.throws($$insert into networking.attendee_groups (event_id, name) values ('e0000000-0000-4000-8000-000000000001', 'Sample Intrusion')$$,
  '42501', 'an org 2 organizer cannot add groups to an org 1 event');
select tests.throws($$insert into networking.group_rules (event_id, from_group_id, to_group_id) values ('e0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000003', 'f0000000-0000-4000-8000-000000000003')$$,
  '42501', 'an org 2 organizer cannot add rules to an org 1 event');
with u as (update networking.tags set name = 'Changed' where event_id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'an org 2 organizer cannot rename org 1 tags');
with u as (update networking.tag_categories set name = 'Changed' where event_id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'an org 2 organizer cannot rename org 1 categories');
with u as (update networking.attendee_groups set name = 'Changed' where event_id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'an org 2 organizer cannot rename org 1 groups');
with d as (delete from networking.tags where event_id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from d) = 0, 'an org 2 organizer cannot delete org 1 tags');
with d as (delete from networking.attendee_groups where event_id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from d) = 0, 'an org 2 organizer cannot delete org 1 groups');
with d as (delete from networking.group_rules where event_id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from d) = 0, 'an org 2 organizer cannot delete org 1 rules');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner looking at org 2's event
select tests.ok((select count(*) from networking.attendee_groups where event_id = 'e0000000-0000-4000-8000-000000000002') = 0,
  'an org 1 organizer reads no group of an org 2 event');
select tests.throws($$insert into networking.attendee_groups (event_id, name) values ('e0000000-0000-4000-8000-000000000002', 'Sample Intrusion')$$,
  '42501', 'an org 1 organizer cannot add groups to an org 2 event');
with u as (update networking.attendee_groups set name = 'Changed' where event_id = 'e0000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from u) = 0, 'an org 1 organizer cannot rename org 2 groups');
-- Their own event is not affected by the other org's rows: rules cannot point at a group of another event.
select tests.throws($$insert into networking.group_rules (event_id, from_group_id, to_group_id) values ('e0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000021')$$,
  '23503', 'a rule cannot point at a group of another event (composite foreign key)');
select tests.throws($$insert into networking.tags (event_id, category_id, name) values ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-0000000000ff', 'Sample Tag')$$,
  '23503', 'a tag cannot be put in a category that does not exist in the event');
rollback;

-- Not signed in: nothing at all.
begin;
select tests.login_anon();
select tests.throws($$select count(*) from networking.tags$$, '42501', 'anon cannot read tags');
select tests.throws($$select count(*) from networking.tag_categories$$, '42501', 'anon cannot read categories');
select tests.throws($$select count(*) from networking.attendee_groups$$, '42501', 'anon cannot read groups');
select tests.throws($$select count(*) from networking.group_rules$$, '42501', 'anon cannot read group rules');
select tests.throws($$select count(*) from networking.attendee_tags$$, '42501', 'anon cannot read attendee tags');
rollback;

-- Platform admins support organizations read-only.
begin;
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.ok((select count(*) from networking.tags where event_id = 'e0000000-0000-4000-8000-000000000001') = 10
                and (select count(*) from networking.group_rules where event_id = 'e0000000-0000-4000-8000-000000000001') = 8,
  'a platform admin reads tags and rules');
select tests.throws($$insert into networking.tags (event_id, category_id, name) values ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Sample Admin Tag')$$,
  '42501', 'a platform admin cannot create tags');
select tests.throws($$insert into networking.attendee_groups (event_id, name) values ('e0000000-0000-4000-8000-000000000001', 'Sample Admin Group')$$,
  '42501', 'a platform admin cannot create groups');
with u as (update networking.group_rules set to_group_id = from_group_id returning 1)
select tests.ok((select count(*) from u) = 0, 'a platform admin cannot change rules');
with d as (delete from networking.attendee_groups returning 1)
select tests.ok((select count(*) from d) = 0, 'a platform admin cannot delete groups');
rollback;

-- ==========================================================================================
-- 3. can_request_meeting(): false for every group pair without a rule, true for each seed rule
-- ==========================================================================================
begin;
-- Sample Attendee 06 (buyer) becomes the second speaker, so every group has two visible, joined
-- members and "same group" pairs can be asked too. Done as the superuser before signing in.
update networking.attendees set group_id = 'f0000000-0000-4000-8000-000000000004' where id = 'c0000000-0000-4000-8000-000000000006';
do $$
declare
  v_expected constant text[] := array['Buyer>Seller', 'Seller>Buyer', 'Buyer>Sponsor', 'Sponsor>Buyer',
                                      'Buyer>Speaker', 'Speaker>Buyer', 'Seller>Speaker', 'Speaker>Seller'];
  v_pairs jsonb;
  v_pair jsonb;
  v_key text;
  v_allowed boolean;
  v_true integer := 0;
  v_false integer := 0;
begin
  select pg_catalog.jsonb_agg(
           pg_catalog.jsonb_build_object('key', gf.name || '>' || gt.name, 'user', fa.user_id, 'from', fa.id, 'to', ta.id)
           order by gf.sort_order, gt.sort_order)
  into v_pairs
  from networking.attendee_groups gf
  cross join networking.attendee_groups gt
  cross join lateral (select a.id, a.user_id from networking.attendees a
                      where a.group_id = gf.id and a.status = 'joined' and a.visibility = 'everyone'
                      order by a.id limit 1) fa
  cross join lateral (select a.id from networking.attendees a
                      where a.group_id = gt.id and a.status = 'joined' and a.visibility = 'everyone'
                      order by a.id desc limit 1) ta
  where gf.event_id = 'e0000000-0000-4000-8000-000000000001' and gt.event_id = 'e0000000-0000-4000-8000-000000000001';

  perform tests.ok(pg_catalog.jsonb_array_length(v_pairs) = 16 and (select pg_catalog.count(distinct (p ->> 'from') || (p ->> 'to')) = 16
                                                               from pg_catalog.jsonb_array_elements(v_pairs) p),
    'the 4 seed groups give 16 distinct sender/recipient pairs (same-group pairs use two different people)');

  for v_pair in select * from pg_catalog.jsonb_array_elements(v_pairs) loop
    v_key := v_pair ->> 'key';
    perform tests.login((v_pair ->> 'user')::uuid);
    v_allowed := networking.can_request_meeting((v_pair ->> 'from')::uuid, (v_pair ->> 'to')::uuid);
    perform tests.ok(v_allowed is not distinct from (v_key = any (v_expected)),
      'can_request_meeting ' || v_key || ' is ' || case when v_key = any (v_expected) then 'true (seed rule)' else 'false (no rule)' end);
    if v_allowed then v_true := v_true + 1; else v_false := v_false + 1; end if;
  end loop;

  perform tests.ok(v_true = 8 and v_false = 8, 'exactly the 8 seed rules are true and the other 8 pairs are false');
end;
$$;
rollback;

begin;
-- A person without a group can neither ask nor be asked while the event has rules.
update networking.attendees set group_id = null where id = 'c0000000-0000-4000-8000-000000000004';
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 buyer
select tests.ok(not networking.can_request_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004'),
  'a buyer cannot request a person without a group');
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04, no group
select tests.ok(not networking.can_request_meeting('c0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001'),
  'a person without a group cannot request a buyer');
rollback;

begin;
-- The answer is only given about the caller's own row (or by an organizer of the event).
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 asks about 02 -> 07 (a seller may ask a speaker)
select tests.ok(not networking.can_request_meeting('c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000007'),
  'an attendee learns nothing about a pair that does not start with their own row');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.ok(not networking.can_request_meeting('c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000007'),
  'an organizer of another org learns nothing either');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 asks about themselves
select tests.ok(networking.can_request_meeting('c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000007'),
  'the same pair is true when asked by the seller themselves');
rollback;

-- ==========================================================================================
-- 4. What an attendee can attach through the API: only active tags of their own event
-- ==========================================================================================
begin;
insert into networking.tag_categories (id, event_id, name) values ('d0000000-0000-4000-8000-0000000000e2', 'e0000000-0000-4000-8000-000000000002', 'Other event category');
insert into networking.tags (id, event_id, category_id, name) values ('d1000000-0000-4000-8000-0000000000e2', 'e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-0000000000e2', 'Other event tag');
update networking.tags set archived_at = now() where id = 'd1000000-0000-4000-8000-000000000005'; -- Healthtech, event 1
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01
select tests.throws($$insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind) values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-0000000000e2', 'interest')$$,
  'NW005', 'direct insert: a tag of another event is refused (NW005)');
select tests.throws($$insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind) values ('e0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-0000000000e2', 'interest')$$,
  '23503', 'direct insert: naming the other event does not help (the attendee is not in it)');
select tests.throws($$insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind) values ('e0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'offer')$$,
  'NW005', 'direct insert: a tag of my event filed under another event is refused (NW005)');
select tests.throws($$insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind) values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000005', 'seek')$$,
  'NW009', 'direct insert: an archived tag is refused (NW009)');
select tests.throws($$select networking.set_my_tags('e0000000-0000-4000-8000-000000000001', array['d1000000-0000-4000-8000-0000000000e2']::uuid[], '{}', '{}')$$,
  'NW005', 'set_my_tags: a tag of another event is refused (NW005), whatever the kind');
select tests.throws($$select networking.set_my_tags('e0000000-0000-4000-8000-000000000001', '{}', array['d1000000-0000-4000-8000-0000000000e2']::uuid[], '{}')$$,
  'NW005', 'set_my_tags: ... as an offer');
select tests.throws($$select networking.set_my_tags('e0000000-0000-4000-8000-000000000001', '{}', '{}', array['d1000000-0000-4000-8000-0000000000e2']::uuid[])$$,
  'NW005', 'set_my_tags: ... as a seek');
select tests.throws($$select networking.set_my_tags('e0000000-0000-4000-8000-000000000002', array['d1000000-0000-4000-8000-0000000000e2']::uuid[], '{}', '{}')$$,
  'NW003', 'set_my_tags: an event the attendee has not joined is refused (NW003)');
select tests.throws($$select networking.set_my_tags('e0000000-0000-4000-8000-000000000001', array['d1000000-0000-4000-8000-000000000005']::uuid[], '{}', '{}')$$,
  'NW009', 'set_my_tags: an archived tag is refused (NW009), whatever the kind');
select tests.throws($$select networking.set_my_tags('e0000000-0000-4000-8000-000000000001', '{}', array['d1000000-0000-4000-8000-000000000005']::uuid[], '{}')$$,
  'NW009', 'set_my_tags: ... as an offer');
select tests.ok((select count(*) from networking.attendee_tags where attendee_id = 'c0000000-0000-4000-8000-000000000001') = 4,
  'every refused call left the attendee''s 4 seed tags as they were');
rollback;
