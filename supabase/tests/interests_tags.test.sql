-- NET-03-1 Interests & intents: tag categories, tags (archive, unique names) and the tag-picking
-- rules on attendee_tags / set_my_tags(). Runs after rls_test.sql (uses its tests.* helpers).
--
-- Seed ids: event 1 = e...01 (org 1), event 2 = e...02 (org 2); org 1 owner b...01, staff b...02,
-- org 2 owner b...03; Sample Attendee 01 = c...01 (user b...11), 02 = c...02 (b...12),
-- 09 = c...09 (hidden). Categories d0...01 Industry, d0...02 Topic; tags d1...01-05, d1...11-15.
-- Attendee 01 starts with interests 03, 11 and seeks 04, 13.

\set ON_ERROR_STOP 1
\set QUIET 1

-- ==========================================================================================
-- 1. Organizers manage categories and tags; names are unique within the event
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
insert into networking.tag_categories (id, event_id, name, sort_order)
values ('d0000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000001', '  Region  ', 3);
select tests.ok((select name from networking.tag_categories where id = 'd0000000-0000-4000-8000-0000000000a1') = 'Region',
  'staff creates a category; the name is trimmed');
insert into networking.tags (id, event_id, category_id, name, sort_order)
values ('d1000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000001',
        'd0000000-0000-4000-8000-0000000000a1', 'Metro   Manila', 1);
select tests.ok((select name from networking.tags where id = 'd1000000-0000-4000-8000-0000000000a1') = 'Metro Manila',
  'staff creates a tag inside it; inner whitespace is collapsed');
select tests.throws($$insert into networking.tag_categories (event_id, name) values ('e0000000-0000-4000-8000-000000000001', 'industry')$$,
  '23505', 'category names are unique within the event (case-insensitive)');
select tests.throws($$insert into networking.tags (event_id, category_id, name) values ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', ' FINTECH ')$$,
  '23505', 'tag names are unique within the category (case and spaces ignored)');
select tests.throws($$insert into networking.tags (event_id, category_id, name) values ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-0000000000a1', 'Payments')$$,
  '23505', 'tag names are unique across categories of the same event');
select tests.throws($$update networking.tags set name = 'AI' where id = 'd1000000-0000-4000-8000-000000000001'$$,
  '23505', 'renaming a tag to a name used in the event fails');
update networking.tags set name = 'Financial technology', sort_order = 9 where id = 'd1000000-0000-4000-8000-000000000001';
select tests.ok((select name = 'Financial technology' and sort_order = 9 from networking.tags where id = 'd1000000-0000-4000-8000-000000000001'),
  'staff renames and reorders a tag');
update networking.tags set archived_at = now() where id = 'd1000000-0000-4000-8000-000000000002';
select tests.ok((select archived_at is not null from networking.tags where id = 'd1000000-0000-4000-8000-000000000002'),
  'staff archives a tag');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
insert into networking.tag_categories (id, event_id, name) values ('d0000000-0000-4000-8000-0000000000b1', 'e0000000-0000-4000-8000-000000000002', 'Industry');
insert into networking.tags (event_id, category_id, name) values ('e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-0000000000b1', 'Fintech');
select tests.ok((select count(*) from networking.tags where event_id = 'e0000000-0000-4000-8000-000000000002' and name = 'Fintech') = 1,
  'the same names can be used in another event');
with u as (update networking.tags set archived_at = now() where event_id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'an organizer of another org cannot archive event 1 tags');
select tests.throws($$insert into networking.tags (event_id, category_id, name) values ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Sample Intrusion')$$,
  '42501', 'an organizer of another org cannot add event 1 tags');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- Sample Attendee 01
select tests.ok((select count(*) from networking.tags where event_id = 'e0000000-0000-4000-8000-000000000001') = 10,
  'attendees read their event''s tags');
select tests.throws($$insert into networking.tags (event_id, category_id, name) values ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Sample Tag')$$,
  '42501', 'attendees cannot create tags');
select tests.throws($$insert into networking.tag_categories (event_id, name) values ('e0000000-0000-4000-8000-000000000001', 'Sample Category')$$,
  '42501', 'attendees cannot create categories');
with u as (update networking.tags set archived_at = now() where event_id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'attendees cannot archive tags');
with u as (update networking.tag_categories set name = 'Changed' returning 1)
select tests.ok((select count(*) from u) = 0, 'attendees cannot rename categories');
rollback;

-- ==========================================================================================
-- 2. Archived tags stay on profiles but cannot be picked again
-- ==========================================================================================
begin;
update networking.tags set archived_at = now() where id in ('d1000000-0000-4000-8000-000000000003', 'd1000000-0000-4000-8000-000000000005');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01 has interest 03
select tests.ok(exists (select 1 from networking.attendee_tags where attendee_id = 'c0000000-0000-4000-8000-000000000001'
                        and tag_id = 'd1000000-0000-4000-8000-000000000003' and kind = 'interest'),
  'an archived tag stays on the profile that has it');
select tests.throws($$insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind) values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000005', 'interest')$$,
  'NW009', 'an archived tag cannot be picked directly');
select tests.throws($$insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind) values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000003', 'offer')$$,
  'NW009', 'an archived tag cannot be picked as another kind either');
select tests.throws($$select networking.set_my_tags('e0000000-0000-4000-8000-000000000001', array['d1000000-0000-4000-8000-000000000003', 'd1000000-0000-4000-8000-000000000005']::uuid[], '{}', '{}')$$,
  'NW009', 'set_my_tags rejects a newly picked archived tag');
select networking.set_my_tags('e0000000-0000-4000-8000-000000000001',
  array['d1000000-0000-4000-8000-000000000003', 'd1000000-0000-4000-8000-000000000012']::uuid[], '{}', '{}');
select tests.ok((select array_agg(tag_id::text order by tag_id) from networking.attendee_tags
                 where attendee_id = 'c0000000-0000-4000-8000-000000000001' and kind = 'interest')
                = array['d1000000-0000-4000-8000-000000000003', 'd1000000-0000-4000-8000-000000000012'],
  'set_my_tags keeps an archived tag the attendee already had');
rollback;

-- ==========================================================================================
-- 3. Offer xor seek, 10 per kind
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01 seeks 13
select tests.throws($$insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind) values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000013', 'offer')$$,
  'NW011', 'a tag the attendee seeks cannot also be offered');
insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000013', 'interest');
select tests.ok(true, 'a sought tag can also be an interest');
select tests.throws($$select networking.set_my_tags('e0000000-0000-4000-8000-000000000001', '{}', array['d1000000-0000-4000-8000-000000000001']::uuid[], array['d1000000-0000-4000-8000-000000000001']::uuid[])$$,
  'NW011', 'set_my_tags rejects the same tag as offer and seek');
-- Moving a tag from seek to offer in one call works (the seek is removed first).
select networking.set_my_tags('e0000000-0000-4000-8000-000000000001', '{}', array['d1000000-0000-4000-8000-000000000013']::uuid[], '{}');
select tests.ok((select array_agg(kind) from networking.attendee_tags
                 where attendee_id = 'c0000000-0000-4000-8000-000000000001') = array['offer'],
  'set_my_tags replaces all kinds (seek 13 became offer 13, the rest removed)');
rollback;

begin;
-- 12 tags in event 1 (10 seeded + 2 more), as the superuser.
insert into networking.tags (id, event_id, category_id, name) values
  ('d1000000-0000-4000-8000-0000000000c1', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'Sample Extra 1'),
  ('d1000000-0000-4000-8000-0000000000c2', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'Sample Extra 2');
select array_agg(id order by id) as all_tags from networking.tags where event_id = 'e0000000-0000-4000-8000-000000000001' \gset
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws(format($$select networking.set_my_tags('e0000000-0000-4000-8000-000000000001', (%L::uuid[])[1:11], '{}', '{}')$$, :'all_tags'),
  'NW010', 'set_my_tags rejects 11 interests');
select networking.set_my_tags('e0000000-0000-4000-8000-000000000001', (:'all_tags'::uuid[])[1:10], '{}', '{}');
select tests.ok((select count(*) from networking.attendee_tags where attendee_id = 'c0000000-0000-4000-8000-000000000001' and kind = 'interest') = 10,
  '10 interests are allowed');
select tests.throws($$insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind) values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-0000000000c2', 'interest')$$,
  'NW010', 'an 11th interest is rejected on direct insert');
insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-0000000000c2', 'seek');
select tests.ok(true, 'the limit is per kind: a seek is still allowed with 10 interests');
rollback;

-- ==========================================================================================
-- 4. set_my_tags: only for the caller's own joined row
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner, not an attendee
select tests.throws($$select networking.set_my_tags('e0000000-0000-4000-8000-000000000001', '{}', '{}', '{}')$$,
  'NW003', 'set_my_tags needs a joined attendee row in the event');
rollback;

begin;
-- A tag of event 2, created as the superuser.
insert into networking.tag_categories (id, event_id, name) values ('d0000000-0000-4000-8000-0000000000b2', 'e0000000-0000-4000-8000-000000000002', 'Other');
insert into networking.tags (id, event_id, category_id, name) values ('d1000000-0000-4000-8000-0000000000b2', 'e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-0000000000b2', 'Other tag');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select networking.set_my_tags('e0000000-0000-4000-8000-000000000001', array['d1000000-0000-4000-8000-0000000000b2']::uuid[], '{}', '{}')$$,
  'NW005', 'set_my_tags rejects a tag of another event');
select tests.throws($$select networking.set_my_tags('e0000000-0000-4000-8000-000000000001', array[null]::uuid[], '{}', '{}')$$,
  '22004', 'set_my_tags rejects null tag ids');
select tests.throws($$insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind) values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000001', 'offer')$$,
  '42501', 'an attendee cannot pick tags for someone else');
rollback;

begin;
select tests.login_anon();
select tests.throws($$select networking.set_my_tags('e0000000-0000-4000-8000-000000000001', '{}', '{}', '{}')$$,
  '42501', 'anon cannot call set_my_tags');
rollback;

-- ==========================================================================================
-- 5. Directory filter reads: other attendees' tags follow visibility
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01
select tests.ok((select count(*) from networking.attendee_tags where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 3,
  'an attendee sees the tags of a visible attendee');
select tests.ok((select count(*) from networking.attendee_tags where attendee_id = 'c0000000-0000-4000-8000-000000000009') = 0,
  'an attendee does not see the tags of a hidden attendee');
rollback;
