-- NET-02-2: people directory. attendee_directory (visibility, blocks, no private columns), tags,
-- groups, group rules for "Request meeting", and isolation between events. Runs after rls_test.sql
-- and uses its tests.* helpers.
--   users  b...11..b...20 = Sample Attendee 01..10 (b...01 organizer of event 1, b...04 platform admin)
--   event 1 = e...01: attendees 01-10 joined (08 visibility matches, 09 hidden, 06 blocked 05), 11-12 invited
--   event 2 = e...02 (SUMMIT27, draft, other organization). Groups: 1 buyer, 2 seller, 3 sponsor, 4 speaker;
--   rules buyer<->seller, buyer<->sponsor, buyer<->speaker, seller<->speaker.
--   01 and 02 have an accepted meeting (so they always see each other).

\set ON_ERROR_STOP 1
\set QUIET 1

-- The view never exposes private columns.
begin;
select tests.ok((select count(*) from information_schema.columns
  where table_schema = 'networking' and table_name = 'attendee_directory'
    and column_name in ('email', 'user_id', 'badge_code', 'status', 'visibility')) = 0,
  'attendee_directory has no email, user id, badge code, status or visibility column');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.attendees where id = 'c0000000-0000-4000-8000-000000000002') = 0,
  'an attendee cannot read another attendee from the attendees table (emails stay private)');
rollback;

-- Everyone-visible attendees are listed; hidden, matches-only (no match) and invited ones are not.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- Sample Attendee 01 (buyer)
select tests.ok((select count(*) from networking.attendee_directory where event_id = 'e0000000-0000-4000-8000-000000000001') = 8,
  'attendee 01 sees 8 people: themself and the 7 visible attendees');
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000009') = 0,
  'a hidden attendee is not in the directory');
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000008') = 0,
  'a matches-only attendee is not shown to someone they do not match');
select tests.ok((select count(*) from networking.attendee_directory where id in
  ('c0000000-0000-4000-8000-000000000011', 'c0000000-0000-4000-8000-000000000012')) = 0,
  'invited attendees (not joined) are not listed');
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000002'
  and name = 'Sample Attendee 02' and company = 'Sample Payments Inc.' and job_title = 'Sales Director') = 1,
  'the directory returns name, title and company of a visible attendee');
rollback;

-- matches: shown only to attendees who match.
begin;
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 buyer seeks cybersecurity and data privacy; 08 offers both
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000008') = 1,
  'a matches-only attendee is shown to someone who matches (offer meets seek)');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 seller: seller<->seller is not an allowed pair
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000008') = 0,
  'a matches-only attendee stays hidden from a different-group attendee whose group may not meet theirs');
select tests.login('b0000000-0000-4000-8000-000000000018'); -- 08 themself
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000008') = 1,
  'an attendee always sees their own entry');
rollback;

-- Organizers see everyone who joined, hidden and matches-only included.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from networking.attendee_directory where event_id = 'e0000000-0000-4000-8000-000000000001') = 10,
  'an organizer sees all 10 joined attendees, including hidden and matches-only');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- owner of another organization
select tests.ok((select count(*) from networking.attendee_directory where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  'organizers of another organization see nobody');
rollback;

-- Changing the visibility setting takes effect at once, for the directory and for tags.
begin;
select tests.login('b0000000-0000-4000-8000-000000000019'); -- 09 was hidden
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000003') = 1, 'sanity: 09 sees attendee 03');
update networking.attendees set visibility = 'everyone' where id = 'c0000000-0000-4000-8000-000000000009';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000009') = 1,
  'visibility everyone: the formerly hidden attendee now appears');
select tests.login('b0000000-0000-4000-8000-000000000019');
update networking.attendees set visibility = 'hidden' where id = 'c0000000-0000-4000-8000-000000000009';
select tests.login('b0000000-0000-4000-8000-000000000013'); -- attendee 03, no meeting with 09
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000009') = 0,
  'visibility hidden: the attendee disappears for everyone else');
select tests.ok((select count(*) from networking.attendee_tags where attendee_id = 'c0000000-0000-4000-8000-000000000009') = 0,
  'a hidden attendee''s tags are not readable either');
select tests.throws($$update networking.attendees set visibility = 'bogus' where id = 'c0000000-0000-4000-8000-000000000003'$$,
  '23514', 'the database rejects an unknown visibility value');
with u as (update networking.attendees set visibility = 'hidden' where id = 'c0000000-0000-4000-8000-000000000004' returning 1)
select tests.ok((select count(*) from u) = 0, 'an attendee cannot change someone else''s visibility');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 hides themself; 02 has a meeting with 01
update networking.attendees set visibility = 'hidden' where id = 'c0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03: no request or meeting with 01
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000001') = 0,
  'a hidden attendee is not shown to attendees without a request or meeting with them');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 has an accepted meeting with 01
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000001') = 1,
  'a hidden attendee stays visible to people they already have a meeting with (agenda, chat)');
rollback;

-- Tags and groups come with the profile; both are scoped to the attendee's own event.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.attendee_tags where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 3,
  'tags of a visible attendee are readable (attendee 02 has 3)');
select tests.ok((select count(*) from networking.tags where event_id = 'e0000000-0000-4000-8000-000000000001') = 10
  and (select count(*) from networking.attendee_groups where event_id = 'e0000000-0000-4000-8000-000000000001') = 4,
  'the event''s tags and groups are readable by its attendees');
select tests.ok((select g.name from networking.attendee_groups g join networking.attendee_directory d on d.group_id = g.id
  where d.id = 'c0000000-0000-4000-8000-000000000002') = 'Seller', 'an attendee''s group resolves to its name');
rollback;

-- Request meeting: allowed only when the group rules (and event state, blocks) allow it.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 buyer
select tests.ok(networking.can_request_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002'),
  'buyer -> seller: the group rules allow a request');
select tests.ok(not networking.can_request_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003'),
  'buyer -> buyer: no rule, so no request');
select tests.ok(not networking.can_request_meeting('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001'),
  'no request to yourself');
select tests.ok(not networking.can_request_meeting('c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000004'),
  'the helper only answers for the caller''s own attendee row');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 seller
select tests.ok(not networking.can_request_meeting('c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000004'),
  'seller -> seller: no rule, so no request');
select tests.ok(networking.can_request_meeting('c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001'),
  'seller -> buyer: allowed');
rollback;

-- An attendee of event 2 cannot see event 1, and an attendee of event 1 cannot see event 2.
begin;
reset role;
update networking.events set status = 'open' where id = 'e0000000-0000-4000-8000-000000000002';
select tests.login('b0000000-0000-4000-8000-000000000022'); -- invited to event 1 (not joined); joins the open event 2 only
select networking.join_event('SUMMIT27') as b_attendee \gset
select tests.ok((select count(*) from networking.attendee_directory where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  'an attendee of event 2 sees nobody of event 1 in the directory');
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000001') = 0,
  'opening an event 1 profile by id returns nothing for an event 2 attendee');
select tests.ok((select count(*) from networking.attendee_tags where event_id = 'e0000000-0000-4000-8000-000000000001') = 0
  and (select count(*) from networking.attendee_groups where event_id = 'e0000000-0000-4000-8000-000000000001') = 0
  and (select count(*) from networking.tags where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  'tags and groups of event 1 are not readable by an attendee of event 2');
select tests.ok(not networking.can_request_meeting(:'b_attendee', 'c0000000-0000-4000-8000-000000000001'),
  'no meeting request across events');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01, event 1 only
select tests.ok((select count(*) from networking.attendee_directory where event_id = 'e0000000-0000-4000-8000-000000000002') = 0,
  'an attendee of event 1 sees nobody of event 2');
select tests.ok((select count(*) from networking.attendee_directory where id = :'b_attendee') = 0,
  'opening an event 2 profile by id returns nothing for an event 1 attendee');
rollback;

-- A user in both events sees each event's people separately.
begin;
reset role;
update networking.events set status = 'open' where id = 'e0000000-0000-4000-8000-000000000002';
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.join_event('SUMMIT27') as second \gset
select tests.ok((select count(*) from networking.attendee_directory where event_id = 'e0000000-0000-4000-8000-000000000002') = 1,
  'in event 2 the user sees only event 2''s people (themself)');
select tests.ok((select count(*) from networking.attendee_directory where event_id = 'e0000000-0000-4000-8000-000000000001') = 8,
  'in event 1 the same user still sees event 1''s people');
rollback;

select 'done' as directory_tests;
