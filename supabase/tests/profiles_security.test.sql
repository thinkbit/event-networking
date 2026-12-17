-- NET-02-3: security checks for profiles and the directory. Runs after rls_test.sql and uses its
-- tests.* helpers.
--   users b...11..b...20 = Sample Attendee 01..10, b...21/22 invited (not joined), b...01 organizer of
--   event 1, b...03 owner of another organization, b...04 platform admin.
--   attendee ids c...01..c...12 (c...09 hidden, c...08 matches-only, c...06 blocked 05).
--   event 1 = e...01, event 2 = e...02 (other organization).

\set ON_ERROR_STOP 1
\set QUIET 1

-- 1. attendee_directory never returns email (or other private columns), whoever is asking.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from information_schema.columns
  where table_schema = 'networking' and table_name = 'attendee_directory'
    and column_name ~* '(email|badge|user_id|status|visibility|token|password)') = 0,
  'attendee_directory exposes no email, badge, user id, status or visibility column');
select tests.throws($$select email from networking.attendee_directory$$, '42703',
  'selecting email from attendee_directory fails (no such column)');
select tests.throws($$select badge_code from networking.attendee_directory$$, '42703',
  'selecting badge_code from attendee_directory fails (no such column)');
select tests.ok((select count(*) from networking.attendee_directory d
  where to_jsonb(d)::text ~* '@example\.(com|ph)') = 0,
  'no row of attendee_directory contains an email address anywhere in its data');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer
select tests.ok((select count(*) from networking.attendee_directory d
  where to_jsonb(d)::text ~* '@example\.(com|ph)') = 0,
  'not even organizers get an email through attendee_directory');
rollback;

-- 2. Removed attendees leave the directory and lose access to it.
begin;
update networking.attendees set status = 'removed' where id = 'c0000000-0000-4000-8000-000000000003';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000003') = 0,
  'a removed attendee is not in the directory');
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000003') = 0,
  'a removed attendee is not in the directory for organizers either');
select tests.login('b0000000-0000-4000-8000-000000000013'); -- the removed attendee
select tests.ok((select count(*) from networking.attendee_directory where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  'a removed attendee sees nobody in the event directory');
select tests.ok(not networking.is_event_attendee('e0000000-0000-4000-8000-000000000001'),
  'a removed attendee is no longer an attendee of the event');
with u as (update networking.attendees set bio = 'still here' where id = 'c0000000-0000-4000-8000-000000000003' returning 1)
select tests.ok((select count(*) from u) = 0, 'a removed attendee cannot edit their profile');
rollback;

-- 3. People of another event never appear, in either direction.
begin;
update networking.events set status = 'open' where id = 'e0000000-0000-4000-8000-000000000002';
insert into networking.attendees (id, event_id, user_id, email, name, status)
values ('c0000000-0000-4000-8000-0000000000f2', 'e0000000-0000-4000-8000-000000000002',
        'b0000000-0000-4000-8000-000000000021', 'outsider@example.com', 'Sample Outsider', 'joined');
select tests.login('b0000000-0000-4000-8000-000000000021'); -- joined to event 2 only
select tests.ok((select count(*) from networking.attendee_directory where event_id = 'e0000000-0000-4000-8000-000000000001') = 0,
  'an attendee of another event sees nobody from this event');
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000001') = 0,
  'an attendee of another event cannot open a profile from this event by id');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-0000000000f2') = 0,
  'event 1 attendees do not see people of event 2');
rollback;

-- 4. An attendee cannot update another attendee's profile (0 rows, nothing changes).
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01
with u as (update networking.attendees
  set name = 'Hacked', bio = 'pwned', company = 'Evil', job_title = 'x', photo_path = 'x/y/z.png', links = '[]'::jsonb
  where id = 'c0000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from u) = 0, 'an attendee cannot update another attendee''s profile fields');
with u as (update networking.attendees set visibility = 'hidden' where id = 'c0000000-0000-4000-8000-000000000002' returning 1)
select tests.ok((select count(*) from u) = 0, 'an attendee cannot hide another attendee');
rollback;
select tests.ok((select name = 'Sample Attendee 02' and bio is distinct from 'pwned' from networking.attendees
  where id = 'c0000000-0000-4000-8000-000000000002'), 'the other attendee''s profile is unchanged');

-- 5. Own group, status and event cannot be changed through the API (42501 = HTTP 403) and nothing changes.
select (select group_id from networking.attendees where id = 'c0000000-0000-4000-8000-000000000001') as g,
       (select status from networking.attendees where id = 'c0000000-0000-4000-8000-000000000001') as s,
       (select event_id from networking.attendees where id = 'c0000000-0000-4000-8000-000000000001') as e,
       (select email from networking.attendees where id = 'c0000000-0000-4000-8000-000000000001') as m,
       (select badge_code from networking.attendees where id = 'c0000000-0000-4000-8000-000000000001') as b,
       (select user_id from networking.attendees where id = 'c0000000-0000-4000-8000-000000000001') as u
\gset before_
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$update networking.attendees set group_id = (select id from networking.attendee_groups
    where event_id = 'e0000000-0000-4000-8000-000000000001' and id <> (select group_id from networking.attendees where id = 'c0000000-0000-4000-8000-000000000001') limit 1)
  where id = 'c0000000-0000-4000-8000-000000000001'$$, '42501', 'changing your own attendee group is forbidden (403)');
rollback;
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$update networking.attendees set status = 'removed' where id = 'c0000000-0000-4000-8000-000000000001'$$,
  '42501', 'changing your own status is forbidden (403)');
rollback;
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$update networking.attendees set event_id = 'e0000000-0000-4000-8000-000000000002' where id = 'c0000000-0000-4000-8000-000000000001'$$,
  '42501', 'moving yourself to another event is forbidden (403)');
rollback;
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$update networking.attendees set email = 'someone.else@example.com' where id = 'c0000000-0000-4000-8000-000000000001'$$,
  '42501', 'changing your own email is forbidden (403)');
rollback;
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$update networking.attendees set badge_code = 'ABCDEFGH' where id = 'c0000000-0000-4000-8000-000000000001'$$,
  '42501', 'changing your own badge code is forbidden (403)');
rollback;
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$update networking.attendees set user_id = 'b0000000-0000-4000-8000-000000000012' where id = 'c0000000-0000-4000-8000-000000000001'$$,
  '42501', 'handing your attendee row to another user is forbidden (403)');
rollback;
select tests.ok((select (group_id, status, event_id, email, badge_code, user_id)::text
  = (:'before_g', :'before_s', :'before_e', :'before_m', :'before_b', :'before_u')::text
  from networking.attendees where id = 'c0000000-0000-4000-8000-000000000001'),
  'after all those attempts group, status, event, email, badge code and user are unchanged');

-- Editing the allowed profile fields still works for the owner.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
with u as (update networking.attendees set bio = 'Updated bio', job_title = 'Head of Sales'
  where id = 'c0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 1, 'an attendee can still edit their own profile fields');
rollback;

-- 6. Over-long bio: the database refuses what the server validation also refuses.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$update networking.attendees set bio = repeat('x', 501) where id = 'c0000000-0000-4000-8000-000000000001'$$,
  '23514', 'a bio over 500 characters is rejected by the database as well');
with u as (update networking.attendees set bio = repeat('x', 500) where id = 'c0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 1, 'a bio of exactly 500 characters is accepted');
rollback;

-- 6b. A profile photo path must point into the attendee's own folder: nobody can show another
-- person's photo as their own by writing that path through the API.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01
select tests.throws($$update networking.attendees set photo_path = 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000002/other.png'
  where id = 'c0000000-0000-4000-8000-000000000001'$$,
  '23514', 'a photo path inside another attendee''s folder is rejected');
select tests.throws($$update networking.attendees set photo_path = '../../etc/passwd' where id = 'c0000000-0000-4000-8000-000000000001'$$,
  '23514', 'a photo path outside any attendee folder is rejected');
with u as (update networking.attendees
  set photo_path = 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/mine.png'
  where id = 'c0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 1, 'a photo path inside the attendee''s own folder is accepted');
with u as (update networking.attendees set photo_path = null where id = 'c0000000-0000-4000-8000-000000000001' returning 1)
select tests.ok((select count(*) from u) = 1, 'removing the photo (null path) is accepted');
rollback;

-- 7. Photos: a user outside the event cannot read a profile photo (nor can an anonymous caller).
begin;
insert into storage.objects (bucket_id, name) values
  ('profile-photos', 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/one.png');
update networking.events set status = 'open' where id = 'e0000000-0000-4000-8000-000000000002';
insert into networking.attendees (id, event_id, user_id, email, name, status)
values ('c0000000-0000-4000-8000-0000000000f2', 'e0000000-0000-4000-8000-000000000002',
        'b0000000-0000-4000-8000-000000000021', 'outsider@example.com', 'Sample Outsider', 'joined');
select tests.login('b0000000-0000-4000-8000-000000000021'); -- joined to event 2 only
select tests.ok((select count(*) from storage.objects where bucket_id = 'profile-photos') = 0,
  'a user who joined only another event cannot read this event''s photo');
select tests.ok(not networking.can_read_profile_photo('e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/one.png'),
  'can_read_profile_photo is false for a user outside the event');
select tests.login('b0000000-0000-4000-8000-000000000022'); -- signed in, joined nothing
select tests.ok((select count(*) from storage.objects where bucket_id = 'profile-photos') = 0,
  'a signed-in user with no attendee row cannot read the photo');
select tests.login_anon();
select tests.throws('select * from storage.objects', '42501', 'an anonymous caller cannot read photos');
rollback;
