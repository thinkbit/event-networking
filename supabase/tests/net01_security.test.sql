-- NET-01-3: access rules of the Events & organizers module, join_event errors, the join rate limit
-- and CSV formula cells. Runs after rls_test.sql; uses its tests.* helpers.
--   org 1 = a...01 (owner b...01, staff b...02), org 2 = a...02 (owner b...03)
--   event 1 = e...01 (org 1, open, EXPO2026, invite-only), event 2 = e...02 (org 2, draft, SUMMIT27)
--   b...11 = Sample Attendee 01 (joined event 1), b...21 = Sample Attendee 11 (invited to event 1, not joined)
--   b...04 = platform admin account, not invited anywhere

\set ON_ERROR_STOP 1
\set QUIET 1

-- An org 2 attendee row to aim at.
insert into networking.attendees (id, event_id, email, name, status)
values ('c3000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002', 'summit.invitee@example.com', 'Sample Summit Invitee', 'invited');

-- ------------------------------------------------------------------------------------------
-- Org A organizer vs Org B events and attendees: no read, update or delete.
-- ------------------------------------------------------------------------------------------
begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner
select tests.ok((select count(*) from networking.events where id = 'e0000000-0000-4000-8000-000000000002') = 0,
  'org A owner cannot read an org B event');
with u as (update networking.events set name = 'Taken over', venue = 'x' where id = 'e0000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from u) = 0, 'org A owner cannot update an org B event');
with d as (delete from networking.events where id = 'e0000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from d) = 0, 'org A owner cannot delete an org B event');
select tests.ok((select count(*) from networking.attendees where event_id = 'e0000000-0000-4000-8000-000000000002') = 0,
  'org A owner cannot read org B attendees');
with u as (update networking.attendees set name = 'Changed' where id = 'c3000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'org A owner cannot update an org B attendee');
with d as (delete from networking.attendees where id = 'c3000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from d) = 0, 'org A owner cannot delete an org B attendee');
select tests.throws($$insert into networking.attendees (event_id, email, name) values ('e0000000-0000-4000-8000-000000000002', 'planted@example.com', 'Sample Planted')$$,
  '42501', 'org A owner cannot add attendees to an org B event');
select tests.throws($$select networking.import_invites('e0000000-0000-4000-8000-000000000002', '[{"name": "Sample Planted", "email": "planted@example.com"}]')$$,
  'NW003', 'org A owner cannot import invites into an org B event');
select tests.throws($$select networking.regenerate_join_code('e0000000-0000-4000-8000-000000000002')$$,
  'NW005', 'org A owner gets not-found when regenerating an org B join code');
select tests.ok((select count(*) from networking.org_roles where org_id = 'a0000000-0000-4000-8000-000000000002') = 0,
  'org A owner cannot read org B organizers');
with d as (delete from networking.org_roles where org_id = 'a0000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from d) = 0, 'org A owner cannot remove org B organizers');
reset role;
select tests.ok((select name from networking.events where id = 'e0000000-0000-4000-8000-000000000002') = 'Sample Tech Summit 2027'
    and (select name from networking.attendees where id = 'c3000000-0000-4000-8000-000000000001') = 'Sample Summit Invitee',
  'org B event and attendee are unchanged');
rollback;

-- ------------------------------------------------------------------------------------------
-- Staff: no event status changes, no organizer role changes.
-- ------------------------------------------------------------------------------------------
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
with u as (update networking.events set status = 'closed' where id = 'e0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'staff cannot change event status');
select tests.throws($$insert into networking.org_roles (org_id, profile_id, role) values ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000011', 'staff')$$,
  '42501', 'staff cannot insert organizer roles');
with u as (update networking.org_roles set role = 'owner' where profile_id = 'b0000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from u) = 0, 'staff cannot promote themselves');
with u as (update networking.org_roles set role = 'staff' where profile_id = 'b0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 0, 'staff cannot demote the owner');
with d as (delete from networking.org_roles where profile_id = 'b0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from d) = 0, 'staff cannot remove an organizer');
select tests.throws($$select networking.add_org_role('a0000000-0000-4000-8000-000000000001', 'attendee02@example.ph', 'staff')$$,
  'NW003', 'staff cannot add organizers through the RPC');
select tests.throws($$select networking.regenerate_join_code('e0000000-0000-4000-8000-000000000001')$$,
  'NW003', 'staff cannot regenerate the join code');
reset role;
select tests.ok((select status from networking.events where id = 'e0000000-0000-4000-8000-000000000001') = 'open'
    and (select role from networking.org_roles where profile_id = 'b0000000-0000-4000-8000-000000000002') = 'staff'
    and (select role from networking.org_roles where profile_id = 'b0000000-0000-4000-8000-000000000001') = 'owner',
  'status and roles are unchanged');
rollback;

-- ------------------------------------------------------------------------------------------
-- Attendees cannot read the invite list.
-- ------------------------------------------------------------------------------------------
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- joined attendee of event 1
select tests.ok((select count(*) from networking.attendees where event_id = 'e0000000-0000-4000-8000-000000000001') = 1,
  'an attendee reads only their own attendees row');
select tests.ok((select count(*) from networking.attendees where status = 'invited') = 0,
  'an attendee cannot read invited rows (the invite list)');
select tests.ok((select count(*) from networking.attendees where email = 'attendee11@example.ph') = 0,
  'an attendee cannot look up an invitee by email');
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000011') = 0,
  'invited (not joined) people are not in the directory either');
select tests.ok((select count(*) from networking.outbox) = 0, 'an attendee cannot read queued invites');
select tests.throws($$select networking.import_invites('e0000000-0000-4000-8000-000000000001', '[{"name": "Sample Friend", "email": "friend@example.com"}]')$$,
  'NW003', 'an attendee cannot import invites');
rollback;

-- ------------------------------------------------------------------------------------------
-- join_event: NW006 for draft and closed events, NW007 for an uninvited email.
-- ------------------------------------------------------------------------------------------
begin;
select tests.login('b0000000-0000-4000-8000-000000000021'); -- attendee 11, invited to event 1
select tests.throws($$select networking.join_event('SUMMIT27')$$, 'NW006', 'join_event raises NW006 for a draft event');
reset role;
update networking.events set status = 'closed' where id = 'e0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000021');
select tests.throws($$select networking.join_event('EXPO2026')$$, 'NW006', 'join_event raises NW006 for a closed event, even for an invited email');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000004'); -- not on event 1's list
select tests.throws($$select networking.join_event('EXPO2026')$$, 'NW007', 'join_event raises NW007 for an uninvited email on an invite-only event');
select tests.ok((select count(*) from networking.attendees where user_id = 'b0000000-0000-4000-8000-000000000004') = 0,
  'the refused join creates no attendee row');
select tests.throws($$select networking.join_event('NOSUCH99')$$, 'NW005', 'an unknown code raises NW005');
rollback;

-- ------------------------------------------------------------------------------------------
-- Join rate limit: 10 recorded failures in 15 minutes -> NW012 for every code.
-- ------------------------------------------------------------------------------------------
begin;
select tests.login('b0000000-0000-4000-8000-000000000021');
select networking.record_join_failure() from generate_series(1, 9);
select tests.throws($$select networking.join_event('NOSUCH99')$$, 'NW005', 'after 9 failures a wrong code still answers NW005');
select networking.record_join_failure();
select tests.throws($$select networking.join_event('NOSUCH99')$$, 'NW012', 'after 10 failures a wrong code answers NW012');
select tests.throws($$select networking.join_event('EXPO2026')$$, 'NW012', 'a valid code gets the same NW012, so it reveals nothing');
select tests.throws($$select networking.join_event('SUMMIT27')$$, 'NW012', 'a draft event''s code gets the same NW012');
select tests.ok((select count(*) from networking.join_failures) = 10, 'a user sees their own failures');
select tests.throws($$insert into networking.join_failures (user_id) values ('b0000000-0000-4000-8000-000000000021')$$,
  '42501', 'clients cannot write join_failures directly');
select tests.throws($$delete from networking.join_failures$$, '42501', 'clients cannot clear their own failures');

select tests.login('b0000000-0000-4000-8000-000000000022'); -- another user is not affected
select tests.ok((select count(*) from networking.join_failures) = 0, 'users cannot see other users'' failures');
select tests.throws($$select networking.join_event('NOSUCH99')$$, 'NW005', 'the limit is per user');

reset role;
update networking.join_failures set created_at = now() - interval '16 minutes'
where user_id = 'b0000000-0000-4000-8000-000000000021';
select tests.login('b0000000-0000-4000-8000-000000000021');
select networking.join_event('EXPO2026') as joined \gset
select tests.ok((select status from networking.attendees where id = :'joined') = 'joined', 'after 15 minutes the invited user joins again normally');

select tests.login_anon();
select tests.throws($$select networking.record_join_failure()$$, '42501', 'anon cannot call record_join_failure');
rollback;

-- ------------------------------------------------------------------------------------------
-- CSV formula cells are stored as text; formula-like emails are refused.
-- ------------------------------------------------------------------------------------------
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.import_invites('e0000000-0000-4000-8000-000000000001', $$[
  {"name": "=HYPERLINK(\"http://example.com\")", "email": "f1@example.com", "company": "+1-555"},
  {"name": "-Sample Minus", "email": "f2@example.com", "company": "@Sample Co."},
  {"name": "Sample Plain", "email": "f3@example.com", "company": "Sample = Co."}
]$$::jsonb);
select tests.ok((select name from networking.attendees where email = 'f1@example.com') = '''=HYPERLINK("http://example.com")'
    and (select company from networking.attendees where email = 'f1@example.com') = '''+1-555',
  'cells starting with = or + are stored with a leading quote');
select tests.ok((select name from networking.attendees where email = 'f2@example.com') = '''-Sample Minus'
    and (select company from networking.attendees where email = 'f2@example.com') = '''@Sample Co.',
  'cells starting with - or @ are stored with a leading quote');
select tests.ok((select name from networking.attendees where email = 'f3@example.com') = 'Sample Plain'
    and (select company from networking.attendees where email = 'f3@example.com') = 'Sample = Co.',
  'other cells are stored unchanged');
select tests.throws($$select networking.import_invites('e0000000-0000-4000-8000-000000000001', '[{"name": "Sample X", "email": "=cmd@example.com"}]')$$,
  '23514', 'an email starting with = is refused');
select tests.ok((select count(*) from networking.attendees where email = '=cmd@example.com') = 0, 'and nothing is stored');
rollback;

reset role;
delete from networking.attendees where id = 'c3000000-0000-4000-8000-000000000001';

select 'done' as net01_security_tests;
