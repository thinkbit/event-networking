-- NET-04-4: undo a skip. set_recommendation_action() has a fourth action, 'unskipped', which deletes
-- only the caller's SKIP of a person. Runs after rls_test.sql.
--   Seed: 01 saved 04 and skipped 08. 09 is hidden. 21 is invited, not joined.

\set ON_ERROR_STOP 1
\set QUIET 1

-- Skip, then undo: the person is recommended again.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'skipped');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 0, 'a skipped person leaves the recommendations');
select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'unskipped');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 1, 'undoing the skip brings the person back');
select tests.ok((select count(*) from networking.recommendation_actions
  where other_attendee_id = 'c0000000-0000-4000-8000-000000000002') = 0, 'the skip row is gone');
-- Undoing twice, or undoing a skip that never existed, is harmless.
select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'unskipped');
select tests.ok(true, 'undoing a skip that is not there does nothing');
rollback;

-- Undo skip only removes a skip; undo save only removes a save.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 saved 04 and skipped 08
select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'unskipped');
select tests.ok((select action from networking.recommendation_actions where other_attendee_id = 'c0000000-0000-4000-8000-000000000004') = 'saved',
  'unskipped leaves a saved person saved');
select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000008', 'unsaved');
select tests.ok((select action from networking.recommendation_actions where other_attendee_id = 'c0000000-0000-4000-8000-000000000008') = 'skipped',
  'unsaved leaves a skipped person skipped');
select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000008', 'unskipped');
select tests.ok((select count(*) from networking.recommendation_actions where other_attendee_id = 'c0000000-0000-4000-8000-000000000008') = 0,
  'unskipped removes the skip');
rollback;

-- Only the caller's own row is touched.
begin;
insert into networking.recommendation_actions (event_id, attendee_id, other_attendee_id, action)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000002', 'skipped');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'unskipped');
reset role;
select tests.ok((select count(*) from networking.recommendation_actions
  where attendee_id = 'c0000000-0000-4000-8000-000000000003' and other_attendee_id = 'c0000000-0000-4000-8000-000000000002') = 1,
  'undoing a skip never removes another attendee''s skip');
rollback;

-- Undo still works after the person hid their profile (a skip must not get stuck).
begin;
insert into networking.recommendation_actions (event_id, attendee_id, other_attendee_id, action)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000009', 'skipped');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000009', 'unskipped');
select tests.ok((select count(*) from networking.recommendation_actions where other_attendee_id = 'c0000000-0000-4000-8000-000000000009') = 0,
  'a skip of a person who is now hidden can still be undone');
rollback;

-- Errors: same codes as unsave.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c9999999-0000-4000-8000-000000000000', 'unskipped')$$,
  'NW005', 'undoing a skip of an unknown id gives NW005');
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000032', 'unskipped')$$,
  'NW005', 'undoing a skip of a person in another event gives NW005');
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'unskipped')$$,
  'NW003', 'the caller cannot undo a skip of themself');
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', null, 'unskipped')$$,
  'NW003', 'a null person gives NW003');
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'undo')$$,
  '22023', 'an unknown action is still rejected');
select tests.login('b0000000-0000-4000-8000-000000000021'); -- invited, not joined
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'unskipped')$$,
  'NW003', 'someone who has not joined gives NW003');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer, not an attendee
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'unskipped')$$,
  'NW003', 'an organizer who is not an attendee gives NW003');
select tests.login_anon();
select tests.throws($$select networking.set_recommendation_action('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'unskipped')$$,
  '42501', 'anon cannot call the function');
rollback;

-- The function is still closed to anon and open to authenticated, with a fixed search_path.
begin;
select tests.ok(not has_function_privilege('anon', 'networking.set_recommendation_action(uuid, uuid, text)', 'execute')
  and has_function_privilege('authenticated', 'networking.set_recommendation_action(uuid, uuid, text)', 'execute'),
  'privileges: authenticated yes, anon no');
select tests.ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
  where p.pronamespace = 'networking'::regnamespace and p.proname = 'set_recommendation_action'),
  'still security definer with an empty search_path');
rollback;
