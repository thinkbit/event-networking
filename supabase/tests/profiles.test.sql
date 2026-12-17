-- NET-02-1: profile editing and per-event profiles, as the app does them (src/app/(app)/profile/actions.ts).
-- Runs after rls_test.sql; uses its tests.* helpers.
--   b...11 = Sample Attendee 01 (c...01, event 1 = e...01), b...12 = Sample Attendee 02 (c...02)
--   event 2 = e...02 (SUMMIT27, other organization, draft, join_mode open)

\set ON_ERROR_STOP 1
\set QUIET 1

-- Joining twice creates nothing new, and an open event creates exactly one joined row per user.
begin;
reset role;
update networking.events set status = 'open' where id = 'e0000000-0000-4000-8000-000000000002';
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin account, not in any event yet
select networking.join_event('SUMMIT27') as first_join \gset
select networking.join_event('summit27') as second_join \gset
select tests.ok(:'first_join' = :'second_join', 'joining the same event twice returns the same attendee');
select tests.ok((select count(*) from networking.attendees where user_id = 'b0000000-0000-4000-8000-000000000004') = 1,
  'joining twice creates no second attendee row');
select tests.ok((select status from networking.attendees where id = :'first_join') = 'joined', 'the new attendee row is joined');
rollback;

-- The attendee edits every profile field and the changes are stored.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
update networking.attendees
set name = 'Sample Attendee One', job_title = 'Head of Sample', company = 'Sample Co.', bio = repeat('b', 500),
    links = '[{"label":"Website","url":"https://example.ph"},{"label":"Portfolio","url":"https://example.com/me"}]'::jsonb,
    photo_path = 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/p.png'
where id = 'c0000000-0000-4000-8000-000000000001';
select tests.ok((select name = 'Sample Attendee One' and job_title = 'Head of Sample' and company = 'Sample Co.'
    and char_length(bio) = 500 and jsonb_array_length(links) = 2 and photo_path like '%/p.png'
  from networking.attendees where id = 'c0000000-0000-4000-8000-000000000001'),
  'attendee saves name, job title, company, a 500-character bio, links and photo path');
select tests.ok((select name from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000001') = 'Sample Attendee One',
  'the change shows in the attendee directory view');
select tests.throws($$update networking.attendees set name = '   ' where id = 'c0000000-0000-4000-8000-000000000001'$$,
  '23514', 'a blank display name is rejected by the database');
select tests.throws($$update networking.attendees set links = (select jsonb_agg(jsonb_build_object('label', 'x', 'url', 'https://example.ph/' || g)) from generate_series(1, 11) g) where id = 'c0000000-0000-4000-8000-000000000001'$$,
  '23514', 'more than 10 links are rejected by the database');
select tests.ok((select count(*) from networking.attendees where id = 'c0000000-0000-4000-8000-000000000002' and name = 'Sample Attendee One') = 0,
  'editing one attendee does not touch another');
rollback;

-- Two events, two profiles: editing one does not change the other, and each event's data stays in that event.
begin;
reset role;
update networking.events set status = 'open' where id = 'e0000000-0000-4000-8000-000000000002';
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01 of event 1 also joins event 2
select networking.join_event('SUMMIT27') as second_attendee \gset
select tests.ok(:'second_attendee' <> 'c0000000-0000-4000-8000-000000000001', 'joining another event creates a separate attendee row');
select tests.ok((select count(*) from networking.attendees where user_id = 'b0000000-0000-4000-8000-000000000011' and status = 'joined') = 2,
  'the user now has one joined profile per event');
update networking.attendees set company = 'Summit Company' where id = :'second_attendee';
select tests.ok((select company from networking.attendees where id = 'c0000000-0000-4000-8000-000000000001') is distinct from 'Summit Company',
  'editing the profile of event 2 leaves the profile of event 1 unchanged');
select tests.ok((select count(*) from networking.attendee_directory where event_id = 'e0000000-0000-4000-8000-000000000002') = 1,
  'in event 2 the attendee sees only the people of event 2');
select tests.ok((select count(*) from networking.attendee_directory where event_id = 'e0000000-0000-4000-8000-000000000001') > 1,
  'in event 1 they still see event 1''s directory');

select tests.login('b0000000-0000-4000-8000-000000000012'); -- attendee 02 is only in event 1
select tests.ok((select count(*) from networking.attendees where event_id = 'e0000000-0000-4000-8000-000000000002') = 0,
  'an attendee of event 1 cannot read event 2 attendee rows');
select tests.ok((select count(*) from networking.attendee_directory where event_id = 'e0000000-0000-4000-8000-000000000002') = 0,
  'an attendee of event 1 sees nobody of event 2 in the directory');
select tests.ok((select count(*) from networking.events where id = 'e0000000-0000-4000-8000-000000000002') = 0,
  'an attendee of event 1 cannot read event 2');
rollback;

select 'done' as profiles_tests;
