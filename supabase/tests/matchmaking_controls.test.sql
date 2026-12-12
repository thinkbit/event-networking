-- NET-04-5: organizer controls for matchmaking. Weights (matchmaking_settings) and pins
-- (matchmaking_pins) are written only by owners and admins, read by organizers (settings also by the
-- event's attendees), never by other organizations or anon. featured_people() shows pinned people to the
-- members of the target group; the preview_* functions show an organizer what one attendee is offered,
-- without that attendee's private blocks, saves and skips. Runs after rls_test.sql.
--   Seed users: b..01 owner of org 1, b..02 staff of org 1, (an admin of org 1 is added inside the tests that need one), b..03 owner of org 2, b..04 platform admin,
--   attendee N is user b..(10+N). Groups: f..01 Buyer, f..02 Seller, f..03 Sponsor, f..04 Speaker.
--   Attendees: 01 03 06 09(hidden) Buyers, 02 04 08(matches) Sellers, 05 10 Sponsors, 07 Speaker,
--   11 and 12 invited. 01 saved 04 and skipped 08. 06 blocked 05. 01 matches 02, 04, 05, 07, 10.
--   06 shares nothing with sponsor 10.

\set ON_ERROR_STOP 1
\set QUIET 1

-- ============================================================================================
-- Weights: RLS and limits
-- ============================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- owner
insert into networking.matchmaking_settings (event_id, weight_shared_interest, weight_offer_meets_seek, weight_group_pair)
  values ('e0000000-0000-4000-8000-000000000001', 3, 5, 0);
select tests.ok((select weight_shared_interest = 3 and weight_offer_meets_seek = 5 and weight_group_pair = 0
  from networking.matchmaking_settings where event_id = 'e0000000-0000-4000-8000-000000000001'), 'an owner sets the weights');
select tests.ok((select updated_by = 'b0000000-0000-4000-8000-000000000001' from networking.matchmaking_settings
  where event_id = 'e0000000-0000-4000-8000-000000000001'), 'updated_by is the signed-in owner');
update networking.matchmaking_settings set weight_group_pair = 2, updated_by = 'b0000000-0000-4000-8000-000000000003'
  where event_id = 'e0000000-0000-4000-8000-000000000001';
select tests.ok((select weight_group_pair = 2 and updated_by = 'b0000000-0000-4000-8000-000000000001' from networking.matchmaking_settings
  where event_id = 'e0000000-0000-4000-8000-000000000001'), 'an owner updates them, and updated_by cannot be forged');
select tests.throws($$update networking.matchmaking_settings set weight_shared_interest = 6 where event_id = 'e0000000-0000-4000-8000-000000000001'$$,
  '23514', 'a weight above 5 is refused');
select tests.throws($$update networking.matchmaking_settings set weight_offer_meets_seek = -1 where event_id = 'e0000000-0000-4000-8000-000000000001'$$,
  '23514', 'a negative weight is refused');
select tests.throws($$update networking.matchmaking_settings set weight_group_pair = null where event_id = 'e0000000-0000-4000-8000-000000000001'$$,
  '23502', 'a weight cannot be empty');
select tests.throws($$insert into networking.matchmaking_settings (event_id) values ('e0000000-0000-4000-8000-000000000002')$$,
  '42501', 'an owner cannot set weights for an event of another organization');
rollback;

begin;
-- The seed has an owner and a staff member only: make attendee 02's user an admin of org 1 (rolled back below).
insert into networking.org_roles (org_id, profile_id, role)
  values ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000012', 'admin');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- admin
insert into networking.matchmaking_settings (event_id, weight_shared_interest) values ('e0000000-0000-4000-8000-000000000001', 1);
select tests.ok((select weight_shared_interest = 1 and weight_offer_meets_seek = 4 and weight_group_pair = 1
  from networking.matchmaking_settings), 'an admin sets weights; the others keep the defaults 4 and 1');
rollback;

begin;
insert into networking.matchmaking_settings (event_id, weight_shared_interest) values ('e0000000-0000-4000-8000-000000000001', 1); -- as superuser
select tests.login('b0000000-0000-4000-8000-000000000002'); -- staff
select tests.ok((select count(*) from networking.matchmaking_settings) = 1, 'staff can read the weights');
select tests.throws($$insert into networking.matchmaking_settings (event_id) values ('e0000000-0000-4000-8000-000000000001')$$,
  '42501', 'staff cannot insert weights');
update networking.matchmaking_settings set weight_shared_interest = 5;
delete from networking.matchmaking_settings;
reset role;
select tests.ok((select weight_shared_interest = 1 and count(*) = 1 from networking.matchmaking_settings group by weight_shared_interest),
  'staff cannot change or delete the weights (the rows are untouched)');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01
select tests.ok((select count(*) from networking.matchmaking_settings) = 1, 'an attendee of the event can read the weights (their list uses them)');
update networking.matchmaking_settings set weight_shared_interest = 5;
delete from networking.matchmaking_settings;
select tests.throws($$insert into networking.matchmaking_settings (event_id) values ('e0000000-0000-4000-8000-000000000001')$$,
  '42501', 'an attendee cannot write weights');
reset role;
select tests.ok((select weight_shared_interest = 1 from networking.matchmaking_settings), 'and the attendee changed nothing');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- owner of org 2
select tests.ok((select count(*) from networking.matchmaking_settings) = 0, 'another organization sees no weights of this event');
update networking.matchmaking_settings set weight_shared_interest = 5;
reset role;
select tests.ok((select weight_shared_interest = 1 from networking.matchmaking_settings), 'and cannot change them');
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.ok((select count(*) from networking.matchmaking_settings) = 1, 'a platform admin reads the weights');
select tests.throws($$insert into networking.matchmaking_settings (event_id) values ('e0000000-0000-4000-8000-000000000002')$$,
  '42501', 'but writes nothing (read-only across organizations)');
select tests.login_anon();
select tests.throws($$select * from networking.matchmaking_settings$$, '42501', 'anon cannot read the weights');
rollback;

-- ============================================================================================
-- Pins: RLS and constraints
-- ============================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- owner
insert into networking.matchmaking_pins (event_id, attendee_id, to_group_id, created_by)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000010', 'f0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000003');
select tests.ok((select count(*) = 1 and bool_and(created_by = 'b0000000-0000-4000-8000-000000000001') from networking.matchmaking_pins),
  'an owner pins a sponsor to the buyers; created_by is the owner, not what the client sent');
select tests.throws($$insert into networking.matchmaking_pins (event_id, attendee_id, to_group_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000010', 'f0000000-0000-4000-8000-000000000001')$$,
  '23505', 'the same pin twice is refused');
select tests.throws($$update networking.matchmaking_pins set to_group_id = 'f0000000-0000-4000-8000-000000000002'$$,
  '42501', 'a pin cannot be edited (only added or removed)');
select tests.throws($$insert into networking.matchmaking_pins (event_id, attendee_id, to_group_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000021', 'f0000000-0000-4000-8000-000000000001')$$,
  '23503', 'a person of another event cannot be pinned (composite foreign key)');
select tests.throws($$insert into networking.matchmaking_pins (event_id, attendee_id, to_group_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000010', 'f0000000-0000-4000-8000-000000000021')$$,
  '23503', 'a group of another event cannot be the target');
select tests.throws($$insert into networking.matchmaking_pins (event_id, attendee_id, to_group_id)
  values ('e0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000021', 'f0000000-0000-4000-8000-000000000021')$$,
  '42501', 'an owner cannot pin in an event of another organization');
rollback;

begin;
insert into networking.org_roles (org_id, profile_id, role)
  values ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000012', 'admin');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- admin
insert into networking.matchmaking_pins (event_id, attendee_id, to_group_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000010', 'f0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from networking.matchmaking_pins) = 1, 'an admin pins a person');
delete from networking.matchmaking_pins;
select tests.ok((select count(*) from networking.matchmaking_pins) = 0, 'and unpins them');
rollback;

begin;
insert into networking.matchmaking_pins (event_id, attendee_id, to_group_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000010', 'f0000000-0000-4000-8000-000000000001');
select tests.login('b0000000-0000-4000-8000-000000000002'); -- staff
select tests.ok((select count(*) from networking.matchmaking_pins) = 1, 'staff can read the pins');
select tests.throws($$insert into networking.matchmaking_pins (event_id, attendee_id, to_group_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', 'f0000000-0000-4000-8000-000000000001')$$,
  '42501', 'staff cannot pin');
delete from networking.matchmaking_pins;
reset role;
select tests.ok((select count(*) from networking.matchmaking_pins) = 1, 'staff cannot unpin (the row is still there)');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01 (a buyer)
select tests.ok((select count(*) from networking.matchmaking_pins) = 0, 'an attendee cannot read the pins table (they only see the result)');
delete from networking.matchmaking_pins;
reset role;
select tests.ok((select count(*) from networking.matchmaking_pins) = 1, 'and cannot delete a pin');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- owner of org 2
select tests.ok((select count(*) from networking.matchmaking_pins) = 0, 'another organization sees no pins');
delete from networking.matchmaking_pins;
reset role;
select tests.ok((select count(*) from networking.matchmaking_pins) = 1, 'and cannot delete them');
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.ok((select count(*) from networking.matchmaking_pins) = 1, 'a platform admin reads the pins');
delete from networking.matchmaking_pins;
reset role;
select tests.ok((select count(*) from networking.matchmaking_pins) = 1, 'but cannot delete them');
select tests.login_anon();
select tests.throws($$select * from networking.matchmaking_pins$$, '42501', 'anon cannot read the pins');
reset role;
-- Removing the person or the group removes the pin.
delete from networking.attendees where id = 'c0000000-0000-4000-8000-000000000010';
select tests.ok((select count(*) from networking.matchmaking_pins) = 0, 'deleting the pinned attendee deletes the pin');
rollback;

-- ============================================================================================
-- featured_people(): who sees whom
-- ============================================================================================
begin;
-- Sponsor 10 (no match with buyer 06) and sponsor 05 (blocked by buyer 06) go to the buyers; seller 04
-- (saved by 01), hidden 09, invited 12 and sponsor 10 again to the sellers.
insert into networking.matchmaking_pins (event_id, attendee_id, to_group_id) values
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000010', 'f0000000-0000-4000-8000-000000000001'),
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', 'f0000000-0000-4000-8000-000000000001'),
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'f0000000-0000-4000-8000-000000000001'),
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000009', 'f0000000-0000-4000-8000-000000000002'),
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000012', 'f0000000-0000-4000-8000-000000000001');

select tests.login('b0000000-0000-4000-8000-000000000016'); -- buyer 06 (blocked 05)
select tests.ok((select array_agg(attendee_id order by name) from networking.featured_people('e0000000-0000-4000-8000-000000000001'))
  = array['c0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000010']::uuid[],
  'a buyer sees the people pinned to buyers: not the sponsor they blocked, not an invited attendee');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000010') = 0, 'a pinned person who does not match is not a recommendation: only featured');
select tests.ok((select interest_ids is not null and offer_ids = array['d1000000-0000-4000-8000-000000000012'::uuid]
  from networking.featured_people('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000010'),
  'featured people come with their tag ids per kind');

select tests.login('b0000000-0000-4000-8000-000000000011'); -- buyer 01 saved 04, skipped 08
select tests.ok((select array_agg(attendee_id order by name) from networking.featured_people('e0000000-0000-4000-8000-000000000001'))
  = array['c0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000010']::uuid[],
  'a person the buyer saved is not featured again (sponsors 05 and 10 are; seller 04 is saved)');

select tests.login('b0000000-0000-4000-8000-000000000012'); -- seller 02
select tests.ok((select array_agg(attendee_id) from networking.featured_people('e0000000-0000-4000-8000-000000000001')) is null,
  'a seller sees nothing pinned to buyers, and the hidden attendee pinned to sellers stays hidden');

select tests.login('b0000000-0000-4000-8000-000000000015'); -- sponsor 05
select tests.ok((select count(*) from networking.featured_people('e0000000-0000-4000-8000-000000000001')) = 0, 'a sponsor sees nothing (no pin targets sponsors)');

select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer, not an attendee
select tests.throws($$select * from networking.featured_people('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'an organizer who is not an attendee gets NW003');
select tests.login('b0000000-0000-4000-8000-000000000021'); -- invited, not joined
select tests.throws($$select * from networking.featured_people('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'someone who has not joined gets NW003');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select * from networking.featured_people('e0000000-0000-4000-8000-000000000002')$$, 'NW003', 'another event gives NW003');
select tests.login_anon();
select tests.throws($$select * from networking.featured_people('e0000000-0000-4000-8000-000000000001')$$, '42501', 'anon cannot call it');
rollback;

-- Group rules still apply: a pin cannot make two groups that may not meet appear to each other.
begin;
insert into networking.matchmaking_pins (event_id, attendee_id, to_group_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000007', 'f0000000-0000-4000-8000-000000000003'); -- speaker to sponsors
-- Whether speakers and sponsors may meet, asked as the superuser (the helper is internal).
select (networking._group_pair_allowed('e0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000004', 'f0000000-0000-4000-8000-000000000003')
  or networking._group_pair_allowed('e0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000003', 'f0000000-0000-4000-8000-000000000004'))::int as may_meet \gset
select tests.login('b0000000-0000-4000-8000-000000000015'); -- sponsor 05
select tests.ok((select count(*) from networking.featured_people('e0000000-0000-4000-8000-000000000001')) = :may_meet,
  'a pin shows the person only when the two groups may meet in at least one direction');
rollback;

-- Same pin in an event whose rules forbid the pair: delete the speaker<->sponsor rules, add a rule that
-- keeps the event rule-based, and the speaker disappears for the sponsor.
begin;
insert into networking.matchmaking_pins (event_id, attendee_id, to_group_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000007', 'f0000000-0000-4000-8000-000000000003');
delete from networking.group_rules where event_id = 'e0000000-0000-4000-8000-000000000001'
  and ((from_group_id = 'f0000000-0000-4000-8000-000000000004' and to_group_id = 'f0000000-0000-4000-8000-000000000003')
    or (from_group_id = 'f0000000-0000-4000-8000-000000000003' and to_group_id = 'f0000000-0000-4000-8000-000000000004'));
select tests.login('b0000000-0000-4000-8000-000000000015'); -- sponsor 05
select tests.ok((select count(*) from networking.featured_people('e0000000-0000-4000-8000-000000000001')) = 0,
  'a speaker pinned to sponsors is not shown when the group rules forbid speaker and sponsor meeting');
rollback;

-- ============================================================================================
-- Preview functions
-- ============================================================================================
begin;
insert into networking.matchmaking_pins (event_id, attendee_id, to_group_id) values
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', 'f0000000-0000-4000-8000-000000000001'),
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000010', 'f0000000-0000-4000-8000-000000000001');

select tests.login('b0000000-0000-4000-8000-000000000002'); -- staff: may preview
select tests.ok((select array_agg(attendee_id order by name) from networking.preview_recommendation_candidates(
  'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001'))
  = array['c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000005',
          'c0000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-000000000010']::uuid[],
  'staff preview attendee 01: the saved person (04) is included because saves and skips are private to the attendee');
select tests.ok((select array_agg(attendee_id order by name) from networking.preview_featured_people(
  'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006'))
  = array['c0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000010']::uuid[],
  'the preview of buyer 06 includes the sponsor they blocked: blocks are private too');
select tests.ok((select count(*) from networking.preview_recommendation_candidates(
  'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000009')) >= 0,
  'a hidden attendee can be previewed (organizers see them)');
select tests.ok((select count(*) from networking.preview_recommendation_candidates(
  'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000009') = 0,
  'a hidden attendee is never in a preview of someone else');
select tests.throws($$select * from networking.preview_recommendation_candidates('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000012')$$,
  'NW005', 'an invited attendee cannot be previewed (NW005)');
select tests.throws($$select * from networking.preview_featured_people('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000012')$$,
  'NW005', 'same for the featured list');
select tests.throws($$select * from networking.preview_recommendation_candidates('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000021')$$,
  'NW005', 'an attendee of another event gives NW005');
select tests.throws($$select * from networking.preview_recommendation_candidates('e0000000-0000-4000-8000-000000000001', 'c9999999-0000-4000-8000-000000000000')$$,
  'NW005', 'an unknown id gives NW005');
select tests.throws($$select * from networking.preview_recommendation_candidates('e0000000-0000-4000-8000-000000000001', null)$$,
  'NW005', 'a null attendee gives NW005');

select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01: not an organizer
select tests.throws($$select * from networking.preview_recommendation_candidates('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001')$$,
  'NW003', 'an attendee cannot preview, not even themself');
select tests.throws($$select * from networking.preview_featured_people('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002')$$,
  'NW003', 'an attendee cannot preview another attendee (featured)');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- owner of org 2
select tests.throws($$select * from networking.preview_recommendation_candidates('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001')$$,
  'NW003', 'another organization cannot preview');
select tests.throws($$select * from networking.preview_featured_people('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001')$$,
  'NW003', 'another organization cannot preview (featured)');
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.throws($$select * from networking.preview_recommendation_candidates('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001')$$,
  'NW003', 'a platform admin is not an organizer of the event, so no preview');
select tests.login_anon();
select tests.throws($$select * from networking.preview_recommendation_candidates('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001')$$,
  '42501', 'anon cannot call the preview');
rollback;

-- ============================================================================================
-- The wrapper keeps NET-04-2 behaviour, and the functions are locked down
-- ============================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01
select tests.ok((select array_agg(attendee_id order by name) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001'))
  = array['c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000007',
          'c0000000-0000-4000-8000-000000000010']::uuid[],
  'recommendation_candidates() still skips the saved person (04) and the skipped one: unchanged by the refactoring');
select tests.throws($$select * from networking._recommendation_candidates_for('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', true)$$,
  '42501', 'the internal candidate function is not callable by clients');
select tests.throws($$select * from networking._featured_people_for('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', true)$$,
  '42501', 'nor the internal featured function');
select tests.ok(not has_function_privilege('anon', 'networking.featured_people(uuid)', 'execute')
  and not has_function_privilege('anon', 'networking.preview_recommendation_candidates(uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'networking.preview_featured_people(uuid, uuid)', 'execute')
  and has_function_privilege('authenticated', 'networking.featured_people(uuid)', 'execute')
  and has_function_privilege('authenticated', 'networking.preview_recommendation_candidates(uuid, uuid)', 'execute')
  and has_function_privilege('authenticated', 'networking.preview_featured_people(uuid, uuid)', 'execute'),
  'public functions: authenticated yes, anon no');
select tests.ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
  from pg_proc p where p.pronamespace = 'networking'::regnamespace
  and p.proname in ('featured_people', 'preview_recommendation_candidates', 'preview_featured_people',
                    '_recommendation_candidates_for', '_featured_people_for', 'recommendation_candidates')),
  'all of them are security definer with an empty search_path');
select tests.ok((select relrowsecurity from pg_class where oid = 'networking.matchmaking_settings'::regclass)
  and (select relrowsecurity from pg_class where oid = 'networking.matchmaking_pins'::regclass), 'RLS is on for both new tables');
select tests.ok(not has_table_privilege('anon', 'networking.matchmaking_settings', 'select')
  and not has_table_privilege('anon', 'networking.matchmaking_pins', 'select'), 'anon has no privileges on the new tables');
rollback;
