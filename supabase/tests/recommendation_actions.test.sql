-- NET-04-2: skip and save. recommendation_actions is private to the attendee, skipped and saved
-- people leave the recommendations, the saved list only shows people who may still be shown, and the
-- write policies refuse people the caller cannot see. Runs after rls_test.sql.
--   Seed: 01 saved 04 and skipped 08. 01 matches 02, 05, 07, 10 (and 04). 06 blocked 05.

\set ON_ERROR_STOP 1
\set QUIET 1

-- Saved and skipped people are not recommended; the saved person is in the saved list.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000004') = 0,
  'a saved person leaves the recommendations');
select tests.ok((select array_agg(name) from networking.saved_people('e0000000-0000-4000-8000-000000000001'))
  = array['Sample Attendee 04'],
  'the saved list holds the saved person');
select tests.ok((select interest_ids is not null and offer_ids = array['d1000000-0000-4000-8000-000000000004'::uuid]
  from networking.saved_people('e0000000-0000-4000-8000-000000000001')), 'saved people come with their tag ids per kind');
rollback;

-- Skip hides, save moves to the list, unsave (delete) brings the person back.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
insert into networking.recommendation_actions (event_id, attendee_id, other_attendee_id, action)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'skipped');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 0, 'skip hides the person from the recommendations');
select tests.ok((select count(*) from networking.saved_people('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 0, 'a skipped person is not in the saved list');
update networking.recommendation_actions set action = 'saved'
  where attendee_id = 'c0000000-0000-4000-8000-000000000001' and other_attendee_id = 'c0000000-0000-4000-8000-000000000002';
select tests.ok((select count(*) from networking.saved_people('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 1, 'save moves a person to the saved list');
delete from networking.recommendation_actions
  where attendee_id = 'c0000000-0000-4000-8000-000000000001' and other_attendee_id = 'c0000000-0000-4000-8000-000000000002';
select tests.ok((select count(*) from networking.saved_people('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 0, 'unsaving removes the person from the saved list');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 1, 'after unsaving the person is recommended again');
select tests.throws($$insert into networking.recommendation_actions (event_id, attendee_id, other_attendee_id, action)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'liked')$$,
  '23514', 'only saved and skipped are valid actions');
select tests.throws($$insert into networking.recommendation_actions (event_id, attendee_id, other_attendee_id, action)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'saved')$$,
  '23514', 'an attendee cannot save or skip themself');
select tests.throws($$insert into networking.recommendation_actions (event_id, attendee_id, other_attendee_id, action)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'skipped')$$,
  '23505', 'one action per pair: a second row for the same person is a unique violation');
rollback;

-- Private to the attendee who made them.
begin;
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02
select tests.ok((select count(*) from networking.recommendation_actions) = 0, 'another attendee sees none of attendee 01''s saves and skips');
select tests.ok((select count(*) from networking.saved_people('e0000000-0000-4000-8000-000000000001')) = 0, 'and their saved list is empty');
select tests.throws($$insert into networking.recommendation_actions (event_id, attendee_id, other_attendee_id, action)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 'skipped')$$,
  '42501', 'an attendee cannot write an action on behalf of someone else');
update networking.recommendation_actions set action = 'skipped' where attendee_id = 'c0000000-0000-4000-8000-000000000001';
delete from networking.recommendation_actions where attendee_id = 'c0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select action from networking.recommendation_actions where other_attendee_id = 'c0000000-0000-4000-8000-000000000004') = 'saved',
  'an attendee can neither change nor delete someone else''s action (attendee 01''s save is untouched)');
select tests.login('b0000000-0000-4000-8000-000000000012');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer
select tests.ok((select count(*) from networking.recommendation_actions) = 0, 'organizers cannot read saves and skips');
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.ok((select count(*) from networking.recommendation_actions) = 0, 'platform admins cannot read saves and skips');
select tests.login_anon();
select tests.throws($$select * from networking.recommendation_actions$$, '42501', 'anon cannot read recommendation_actions');
rollback;

-- Writes refuse people the caller cannot see (hidden attendee 09).
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$insert into networking.recommendation_actions (event_id, attendee_id, other_attendee_id, action)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000009', 'saved')$$,
  '42501', 'a hidden attendee cannot be saved');
select tests.throws($$insert into networking.recommendation_actions (event_id, attendee_id, other_attendee_id, action)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000011', 'saved')$$,
  '42501', 'an invited attendee who has not joined cannot be saved');
select tests.throws($$insert into networking.recommendation_actions (event_id, attendee_id, other_attendee_id, action)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000021', 'saved')$$,
  '42501', 'a person of another event cannot be saved');
rollback;

-- The saved list drops people who can no longer be shown.
begin;
update networking.attendees set visibility = 'hidden' where id = 'c0000000-0000-4000-8000-000000000004';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.saved_people('e0000000-0000-4000-8000-000000000001')) = 0,
  'a saved person who hides their profile leaves the saved list');
rollback;

begin;
insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.saved_people('e0000000-0000-4000-8000-000000000001')) = 0,
  'a saved person who blocked the caller leaves the saved list');
rollback;

begin;
update networking.attendees set status = 'removed' where id = 'c0000000-0000-4000-8000-000000000004';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.saved_people('e0000000-0000-4000-8000-000000000001')) = 0,
  'a saved person who left the event leaves the saved list');
rollback;

begin;
delete from networking.group_rules where event_id = 'e0000000-0000-4000-8000-000000000001' and from_group_id = 'f0000000-0000-4000-8000-000000000001' and to_group_id = 'f0000000-0000-4000-8000-000000000002';
delete from networking.group_rules where event_id = 'e0000000-0000-4000-8000-000000000001' and from_group_id = 'f0000000-0000-4000-8000-000000000002' and to_group_id = 'f0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.saved_people('e0000000-0000-4000-8000-000000000001')) = 0,
  'a saved person whose group may no longer meet the caller''s leaves the saved list');
rollback;

-- Who may call saved_people.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$select * from networking.saved_people('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'a non-attendee gets NW003');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select * from networking.saved_people('e0000000-0000-4000-8000-000000000002')$$, 'NW003', 'an attendee of another event gets NW003');
select tests.login_anon();
select tests.throws($$select * from networking.saved_people('e0000000-0000-4000-8000-000000000001')$$, '42501', 'anon cannot call saved_people');
rollback;
