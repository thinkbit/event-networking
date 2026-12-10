-- NET-04-3: security and scale checks for the matchmaking module. Runs after rls_test.sql.
--   users b...11..b...20 = Sample Attendee 01..10; attendees c...01..12 (11, 12 invited)
--   Groups: 01 buyer, 02 seller, 03 buyer, 04 seller, 05 sponsor, 06 buyer, 07 speaker, 08 seller
--   (visibility matches), 09 buyer (hidden), 10 sponsor. 06 blocked 05. Seed: 01 saved 04, skipped 08.
--   Rules: buyer<->seller, buyer<->sponsor, buyer<->speaker, seller<->speaker.
-- Covered here: who may read recommendation_actions, the server-side functions and their grants,
-- the event boundary, blocked / hidden / group-forbidden people, the NW005 contract of
-- set_recommendation_action(), tags that stay private, archived tags, and 500 attendees in < 2 s.

\set ON_ERROR_STOP 1
\set QUIET 1

-- ============================================================================================
-- recommendation_actions: nobody but the owner reads, changes or even detects a row.
-- ============================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.ok((select count(*) from networking.recommendation_actions) = 2, 'sanity: attendee 01 sees their own 2 rows (saved 04, skipped 08)');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02, no rows of their own
select tests.ok((select count(*) from networking.recommendation_actions where attendee_id = 'c0000000-0000-4000-8000-000000000001') = 0,
  'attendee 02 cannot read attendee 01''s recommendation_actions, even when filtering for them');
select tests.ok((select count(*) from networking.recommendation_actions) = 0, 'attendee 02 reads no recommendation_actions at all');
select tests.login('b0000000-0000-4000-8000-000000000014'); -- 04 was SAVED by 01
select tests.ok((select count(*) from networking.recommendation_actions where other_attendee_id = 'c0000000-0000-4000-8000-000000000004') = 0,
  'the person who was saved cannot see that they were saved');
select tests.login('b0000000-0000-4000-8000-000000000018'); -- 08 was SKIPPED by 01
select tests.ok((select count(*) from networking.recommendation_actions) = 0, 'the person who was skipped cannot see that either');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer of the event
select tests.ok((select count(*) from networking.recommendation_actions) = 0, 'an organizer of the event reads no recommendation_actions');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- owner of the other organization
select tests.ok((select count(*) from networking.recommendation_actions) = 0, 'an organizer of another organization reads none either');
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.ok((select count(*) from networking.recommendation_actions) = 0, 'a platform admin reads none');
rollback;

-- ============================================================================================
-- The recommendation functions run in the database, as the caller, and are closed to anon.
-- ============================================================================================
select tests.ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'networking' and p.proname in ('recommendation_candidates', 'saved_people', 'set_recommendation_action')),
  'the three functions are SECURITY DEFINER with search_path = ""');
select tests.ok(not has_function_privilege('anon', 'networking.recommendation_candidates(uuid)', 'execute')
  and not has_function_privilege('anon', 'networking.saved_people(uuid)', 'execute')
  and not has_function_privilege('anon', 'networking.set_recommendation_action(uuid, uuid, text)', 'execute'),
  'anon cannot execute any of them');
select tests.ok(has_function_privilege('authenticated', 'networking.recommendation_candidates(uuid)', 'execute')
  and has_function_privilege('authenticated', 'networking.saved_people(uuid)', 'execute')
  and has_function_privilege('authenticated', 'networking.set_recommendation_action(uuid, uuid, text)', 'execute'),
  'signed-in users can execute them');
select tests.ok(not has_function_privilege('authenticated', 'networking._is_match(uuid, uuid)', 'execute'),
  'the internal helper that takes arbitrary attendees is not callable by clients');

-- ============================================================================================
-- Event boundary. Users 11 and 12 also join event 2 (SUMMIT27) with one shared tag.
-- ============================================================================================
begin;
insert into networking.tag_categories (id, event_id, name, sort_order)
  values ('d0000000-0000-4000-8000-000000000091', 'e0000000-0000-4000-8000-000000000002', 'Sample Category', 1);
insert into networking.tags (id, event_id, category_id, name, sort_order)
  values ('d1000000-0000-4000-8000-000000000091', 'e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000091', 'Sample Summit Tag', 1);
insert into networking.attendees (id, event_id, user_id, email, name, group_id, visibility, status) values
  ('c0000000-0000-4000-8000-000000000031', 'e0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000011',
   'delegate31@example.ph', 'Sample Delegate 31', 'f0000000-0000-4000-8000-000000000021', 'everyone', 'joined'),
  ('c0000000-0000-4000-8000-000000000032', 'e0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000012',
   'delegate32@example.ph', 'Sample Delegate 32', 'f0000000-0000-4000-8000-000000000021', 'everyone', 'joined');
insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind) values
  ('e0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000031', 'd1000000-0000-4000-8000-000000000091', 'interest'),
  ('e0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000032', 'd1000000-0000-4000-8000-000000000091', 'interest');

select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select array_agg(name) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000002'))
  = array['Sample Delegate 32'], 'in event 2 the caller gets only event 2 people');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000002')
  where attendee_id::text like 'c0000000-0000-4000-8000-0000000000__' and name like 'Sample Attendee%') = 0,
  'no event 1 attendee appears in the event 2 list');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where name like 'Sample Delegate%') = 0, 'no event 2 attendee appears in the event 1 list');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')) = 4,
  'the event 1 list is unchanged by the second event (02, 05, 07, 10)');
select tests.ok((select count(*) from networking.saved_people('e0000000-0000-4000-8000-000000000002')) = 0,
  'a saved list is per event: the event 1 save of 04 is not in event 2');
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03 never joined event 2
select tests.throws($$select * from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000002')$$,
  'NW003', 'asking for an event the caller has not joined gives NW003');
select tests.throws($$select * from networking.saved_people('e0000000-0000-4000-8000-000000000002')$$,
  'NW003', 'and so does the saved list');

-- NW005: a target outside the event looks exactly like a made-up id.
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000032', 'saved')$$,
  'NW005', 'saving an attendee of another event gives NW005');
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000032', 'skipped')$$,
  'NW005', 'skipping an attendee of another event gives NW005');
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000032', 'unsaved')$$,
  'NW005', 'unsaving an attendee of another event gives NW005');
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002', 'saved')$$,
  'NW005', 'saving an event 1 attendee while naming event 2 gives NW005');
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c9999999-0000-4000-8000-000000000000', 'saved')$$,
  'NW005', 'an id that does not exist gives NW005');
rollback;

-- ============================================================================================
-- set_recommendation_action(): the caller, the action and every kind of unavailable target.
-- ============================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000009', 'saved')$$,
  'NW005', 'a hidden attendee gives NW005, the same as a missing one');
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000011', 'saved')$$,
  'NW005', 'an invited attendee who has not joined gives NW005');
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000008', 'saved')$$,
  'NW005', 'a matches-only attendee who does not match the caller gives NW005');
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'saved')$$,
  'NW003', 'the caller cannot save themself');
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'liked')$$,
  '22023', 'an unknown action is rejected');
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', null)$$,
  '22023', 'a null action is rejected');
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', null, 'saved')$$,
  'NW003', 'a null person is rejected');
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 blocked 05
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', 'saved')$$,
  'NW005', 'the person you blocked gives NW005');
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05 was blocked by 06
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006', 'skipped')$$,
  'NW005', 'a person who blocked you gives NW005');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer, not an attendee
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'saved')$$,
  'NW003', 'an organizer who is not an attendee gives NW003');
select tests.login('b0000000-0000-4000-8000-000000000021'); -- invited, not joined
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'saved')$$,
  'NW003', 'someone invited but not joined gives NW003');
select tests.login_anon();
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'saved')$$,
  '42501', 'anon cannot call it');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'saved');
select tests.ok((select action from networking.recommendation_actions where other_attendee_id = 'c0000000-0000-4000-8000-000000000002') = 'saved',
  'save stores a saved row for the caller');
select tests.ok((select count(*) from networking.saved_people('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 1
  and (select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 0,
  'a saved person is in the saved list and no longer recommended');
select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'skipped');
select tests.ok((select count(*) from networking.recommendation_actions where other_attendee_id = 'c0000000-0000-4000-8000-000000000002') = 1
  and (select action from networking.recommendation_actions where other_attendee_id = 'c0000000-0000-4000-8000-000000000002') = 'skipped',
  'skipping after saving replaces the row: the latest choice wins, one row per person');
select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'unsaved');
select tests.ok((select action from networking.recommendation_actions where other_attendee_id = 'c0000000-0000-4000-8000-000000000002') = 'skipped',
  'unsave only removes a save: a skip stays a skip');
select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'saved');
select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'unsaved');
select tests.ok((select count(*) from networking.recommendation_actions where other_attendee_id = 'c0000000-0000-4000-8000-000000000002') = 0
  and (select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 1,
  'unsave deletes the save and the person is recommended again');
rollback;

-- A save of someone who has since hidden their profile can still be removed.
begin;
update networking.attendees set visibility = 'hidden' where id = 'c0000000-0000-4000-8000-000000000004'; -- 01 saved 04 in the seed
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.saved_people('e0000000-0000-4000-8000-000000000001')) = 0, 'sanity: the hidden person left the saved list');
select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'unsaved');
select tests.ok((select count(*) from networking.recommendation_actions where other_attendee_id = 'c0000000-0000-4000-8000-000000000004') = 0,
  'unsave still works after the saved person became hidden');
rollback;

-- ============================================================================================
-- Blocked, hidden and group-forbidden people never come back, even when they share tags.
-- Attendee 02 (seller; Fintech, E-commerce; offers Payments):
--   01 buyer (E-commerce, seeks Payments)  allowed, until 02 blocks them
--   04 seller (E-commerce)                 same group: may not meet
--   09 buyer (Fintech)                     hidden
-- ============================================================================================
begin;
select tests.ok((select count(*) from networking.attendee_tags a join networking.attendee_tags b on b.tag_id = a.tag_id and b.kind = a.kind
  where a.attendee_id = 'c0000000-0000-4000-8000-000000000002' and b.attendee_id = 'c0000000-0000-4000-8000-000000000004' and a.kind = 'interest') > 0
  and (select count(*) from networking.attendee_tags a join networking.attendee_tags b on b.tag_id = a.tag_id and b.kind = a.kind
  where a.attendee_id = 'c0000000-0000-4000-8000-000000000002' and b.attendee_id = 'c0000000-0000-4000-8000-000000000009' and a.kind = 'interest') > 0,
  'sanity: 02 shares an interest with the same-group seller 04 and with the hidden buyer 09');
select tests.login('b0000000-0000-4000-8000-000000000012');
select tests.ok((select array_agg(name order by name) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001'))
  = array['Sample Attendee 01'], 'attendee 02 gets 01 only: not the same-group seller 04, not the hidden buyer 09');
rollback;

begin;
insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001');
select tests.login('b0000000-0000-4000-8000-000000000012');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')) = 0,
  'blocked, hidden and group-forbidden people are all absent: attendee 02 has no recommendations left');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 0,
  'the blocked person does not get the blocker either');
rollback;

-- ============================================================================================
-- Tags stay private: the function returns exactly the tags the caller may already read.
-- ============================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.ok((select count(*) from networking.attendee_tags where attendee_id = 'c0000000-0000-4000-8000-000000000008') = 0,
  'sanity: the tags of the matches-only attendee 08 are unreadable for 01 (no match)');
select tests.ok(
  (select coalesce(sum(coalesce(cardinality(interest_ids), 0) + coalesce(cardinality(offer_ids), 0) + coalesce(cardinality(seek_ids), 0)), 0)
     from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001'))
  = (select count(*) from networking.attendee_tags t
      where t.attendee_id in (select attendee_id from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001'))),
  'the tags returned for the candidates are exactly the tag rows the caller can read (nothing extra)');
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 matches 08
select tests.ok((select count(*) from networking.attendee_tags where attendee_id = 'c0000000-0000-4000-8000-000000000008') = 2,
  'a matching attendee can read the matches-only attendee''s tags');
rollback;

-- A saved matches-only person disappears, tags included, once the match is gone.
begin;
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 seeks Cybersecurity and Data privacy; 08 offers both
select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000008', 'saved');
select tests.ok((select count(*) from networking.saved_people('e0000000-0000-4000-8000-000000000001')) = 1, 'sanity: 06 saved the matches-only attendee 08');
delete from networking.attendee_tags where attendee_id = 'c0000000-0000-4000-8000-000000000006' and kind = 'seek';
select tests.ok((select count(*) from networking.saved_people('e0000000-0000-4000-8000-000000000001')) = 0,
  'once 06 no longer matches 08, the saved list stops showing 08');
select tests.ok((select count(*) from networking.attendee_tags where attendee_id = 'c0000000-0000-4000-8000-000000000008') = 0,
  'and 08''s tags are unreadable again');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000008') = 0,
  'and 08 is not recommended');
rollback;

-- ============================================================================================
-- Archived tags still count (they stay on profiles; nobody can pick them again).
-- ============================================================================================
begin;
update networking.tags set archived_at = now()
  where id in ('d1000000-0000-4000-8000-000000000003', 'd1000000-0000-4000-8000-000000000013'); -- E-commerce, Payments
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 1,
  'a match through archived tags is still recommended');
select tests.ok((select 'd1000000-0000-4000-8000-000000000013'::uuid = any(offer_ids)
  from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000002'),
  'and the archived tag id is still returned, so the app can name it');
rollback;

-- ============================================================================================
-- Scale: 500 generated attendees (fake, @example.ph) in event 1, all with tags; the caller's
-- recommendation and saved queries answer in under 2 seconds. Rolled back.
-- ============================================================================================
begin;
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
select '00000000-0000-0000-0000-000000000000', ('b1000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'authenticated', 'authenticated',
  'generated' || g || '@example.com', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', ''
from generate_series(1, 500) g;
insert into networking.attendees (id, event_id, user_id, email, name, group_id, visibility, status)
select ('c1000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'e0000000-0000-4000-8000-000000000001',
  ('b1000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'generated' || g || '@example.ph',
  'Generated Attendee ' || lpad(g::text, 3, '0'), ('f0000000-0000-4000-8000-00000000000' || (1 + g % 4))::uuid,
  case when g % 17 = 0 then 'hidden' when g % 11 = 0 then 'matches' else 'everyone' end, 'joined'
from generate_series(1, 500) g;
insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind)
select distinct on (a.id, t.id) 'e0000000-0000-4000-8000-000000000001', a.id, t.id, (array['interest', 'offer', 'seek'])[1 + ((g + k) % 3)]
from generate_series(1, 500) g
join networking.attendees a on a.id = ('c1000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid
cross join generate_series(1, 4) k
join (select id, row_number() over (order by id) rn from networking.tags where event_id = 'e0000000-0000-4000-8000-000000000001') t
  on t.rn = 1 + ((g * k) % 10)
on conflict do nothing;
select tests.ok((select count(*) from networking.attendees where event_id = 'e0000000-0000-4000-8000-000000000001' and status = 'joined') >= 500,
  'sanity: the event now has 500 or more joined attendees');

select tests.login('b0000000-0000-4000-8000-000000000011');
select set_config('nwtest.t0', clock_timestamp()::text, true);
select count(*) as n from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001') \gset
select tests.ok(clock_timestamp() - current_setting('nwtest.t0')::timestamptz < interval '2 seconds',
  'recommendation_candidates answers in under 2 seconds with 500+ attendees');
select tests.ok(:n > 50, 'and returns a realistic number of matches') ;
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where name like 'Generated Attendee%' and attendee_id in (select id from networking.attendees where visibility = 'hidden')) = 0,
  'none of the generated hidden attendees is returned');
select set_config('nwtest.t1', clock_timestamp()::text, true);
select count(*) as m from networking.saved_people('e0000000-0000-4000-8000-000000000001') \gset
select tests.ok(clock_timestamp() - current_setting('nwtest.t1')::timestamptz < interval '2 seconds',
  'saved_people answers in under 2 seconds with 500+ attendees');
rollback;
