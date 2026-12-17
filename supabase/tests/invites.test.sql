-- NET-01-2: attendee invite import (import_invites), join code regeneration (regenerate_join_code)
-- and joining an invite-only event with the code. Runs after rls_test.sql; uses its tests.* helpers.
--   org 1 = a...01 (owner b...01, staff b...02), org 2 = a...02 (owner b...03)
--   event 1 = e...01 (org 1, open, join code EXPO2026, invite-only), groups f...01 Buyer, f...02 Seller
--   event 2 = e...02 (org 2, draft)

\set ON_ERROR_STOP 1
\set QUIET 1

-- Import: only new emails are added as invited, one queued outbox invite each; a re-import adds nobody.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.import_invites('e0000000-0000-4000-8000-000000000001', $$[
  {"name": "Sample Invitee 01", "email": "Invitee01@Example.com", "company": "Sample Co.", "group_id": "f0000000-0000-4000-8000-000000000001"},
  {"name": "Sample Invitee 02", "email": "invitee02@example.com", "company": "", "group_id": null},
  {"name": "Sample Invitee 01 again", "email": "invitee01@example.com", "company": null, "group_id": null},
  {"name": "Sample Attendee 01", "email": "attendee01@example.ph", "company": null, "group_id": null}
]$$::jsonb) as first_import \gset
select tests.ok((:'first_import'::jsonb ->> 'added')::int = 2 and (:'first_import'::jsonb ->> 'skipped')::int = 2,
  'first import adds the 2 new emails and skips the in-file and existing duplicates');
select tests.ok((select count(*) from networking.attendees
    where event_id = 'e0000000-0000-4000-8000-000000000001' and email in ('invitee01@example.com', 'invitee02@example.com') and status = 'invited') = 2,
  'new rows are invited attendees with lowercased emails');
select tests.ok((select group_id from networking.attendees where email = 'invitee01@example.com') = 'f0000000-0000-4000-8000-000000000001'
    and (select company from networking.attendees where email = 'invitee02@example.com') is null,
  'group is set and a blank company is stored as null');
select tests.ok((select count(*) from networking.outbox where template = 'event.invite' and status = 'queued'
    and event_id = 'e0000000-0000-4000-8000-000000000001') = 2,
  'one queued event.invite outbox row per new attendee');
select tests.ok((select payload ->> 'join_code' from networking.outbox where to_email = 'invitee01@example.com') = 'EXPO2026',
  'the invite carries the event join code');
select tests.ok((select count(*) from networking.audit_log where action = 'attendees.imported') = 1, 'the import is audited');

select networking.import_invites('e0000000-0000-4000-8000-000000000001', $$[
  {"name": "Sample Invitee 01", "email": "invitee01@example.com", "company": "Sample Co.", "group_id": "f0000000-0000-4000-8000-000000000001"},
  {"name": "Sample Invitee 02", "email": "INVITEE02@example.com", "company": null, "group_id": null}
]$$::jsonb) as second_import \gset
select tests.ok((:'second_import'::jsonb ->> 'added')::int = 0, 'importing the same rows again adds nobody');
select tests.ok((select count(*) from networking.outbox where template = 'event.invite') = 2, 'and queues no new invites');
rollback;

-- Import errors leave nothing behind.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$select networking.import_invites('e0000000-0000-4000-8000-000000000001', '[{"name": "Sample Bad", "email": "not-an-email", "company": null, "group_id": null}]')$$,
  '23514', 'an invalid email is rejected by the database');
select tests.throws($$select networking.import_invites('e0000000-0000-4000-8000-000000000001', '{"name": "x"}')$$,
  '22023', 'rows must be an array');
select tests.throws($$select networking.import_invites('e0000000-0000-4000-8000-000000000001', (select jsonb_agg(jsonb_build_object('name', 'Sample ' || g, 'email', 'bulk' || g || '@example.com')) from generate_series(1, 2001) g))$$,
  '22023', 'more than 2000 rows are rejected');
select tests.ok((select count(*) from networking.attendees where email like 'bulk%') = 0, 'a rejected import adds nobody');
reset role;
insert into networking.attendee_groups (id, event_id, name) values
  ('f2000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002', 'Other Event Group');
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$select networking.import_invites('e0000000-0000-4000-8000-000000000001', '[{"name": "Sample X", "email": "x@example.com", "company": null, "group_id": "f2000000-0000-4000-8000-000000000001"}]')$$,
  '23503', 'a group of another event is rejected');
rollback;

-- Who may import.
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff runs the event
select networking.import_invites('e0000000-0000-4000-8000-000000000001', '[{"name": "Sample Staff Invite", "email": "staffinvite@example.com"}]') as staff_import \gset
select tests.ok((:'staff_import'::jsonb ->> 'added')::int = 1, 'org staff can import invites');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.throws($$select networking.import_invites('e0000000-0000-4000-8000-000000000001', '[{"name": "Sample Hijack", "email": "hijack@example.com"}]')$$,
  'NW003', 'another org cannot import into this event');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- an attendee
select tests.throws($$select networking.import_invites('e0000000-0000-4000-8000-000000000001', '[{"name": "Sample Self", "email": "self@example.com"}]')$$,
  'NW003', 'attendees cannot import invites');
select tests.login_anon();
select tests.throws($$select networking.import_invites('e0000000-0000-4000-8000-000000000001', '[]')$$,
  '42501', 'anon cannot call import_invites');
rollback;

-- Join code: regenerate, old code fails with NW005, new one works; staff and other orgs cannot.
begin;
select tests.login('b0000000-0000-4000-8000-000000000002');
select tests.throws($$select networking.regenerate_join_code('e0000000-0000-4000-8000-000000000001')$$,
  'NW003', 'staff cannot regenerate the join code');
select tests.login('b0000000-0000-4000-8000-000000000003');
select tests.throws($$select networking.regenerate_join_code('e0000000-0000-4000-8000-000000000001')$$,
  'NW005', 'another org gets not-found');
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.regenerate_join_code('e0000000-0000-4000-8000-000000000001') as new_code \gset
select tests.ok(:'new_code' <> 'EXPO2026' and :'new_code' ~ '^[A-Z0-9]{8}$', 'owner gets a new 8-character code');
select tests.ok((select join_code from networking.events where id = 'e0000000-0000-4000-8000-000000000001') = :'new_code', 'the event stores the new code');
select networking.import_invites('e0000000-0000-4000-8000-000000000001', '[{"name": "Sample Invitee 03", "email": "invitee03@example.com"}]') as invite3 \gset

reset role;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data) values
  ('b2000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'invitee03@example.com', now(), '{"full_name": "Sample Invitee 03"}'),
  ('b2000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'stranger@example.com', now(), '{"full_name": "Sample Stranger"}');

select tests.login('b2000000-0000-4000-8000-000000000001');
select tests.throws($$select networking.join_event('EXPO2026')$$, 'NW005', 'the old join code fails with NW005');
select networking.join_event(lower(:'new_code')) as joined_id \gset
select tests.ok((select status from networking.attendees where id = :'joined_id') = 'joined'
    and (select email from networking.attendees where id = :'joined_id') = 'invitee03@example.com',
  'an invited email joins the invite-only event with the new code');
select tests.login('b2000000-0000-4000-8000-000000000002');
select tests.throws(format('select networking.join_event(%L)', :'new_code'), 'NW007', 'an email not on the list gets NW007');
rollback;

select 'done' as invites_tests;
