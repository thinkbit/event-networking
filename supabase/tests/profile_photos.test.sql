-- NET-02-1: profile-photos Storage bucket (policies on storage.objects) and the path helpers.
-- Runs after rls_test.sql (fresh database with migrations + seed). Impersonation like rls_test.sql.
--   b...11 = Sample Attendee 01 (c...01), b...12 = Sample Attendee 02 (c...02), both event 1 (e...01)
--   b...06 attendee 06 blocked attendee 05 (b...15). Sample Attendee 09 is `hidden` (c...09).
--   b...01 organizer of event 1 (org 1), b...03 owner of org 2 (other organization), b...04 platform admin.

\set ON_ERROR_STOP 1
\set QUIET 1

-- Uses the tests.* helpers (ok, throws, login, login_anon) that rls_test.sql creates; run.sh runs that file first.

-- ------------------------------------------------------------------------------------------
-- Bucket and path helpers
-- ------------------------------------------------------------------------------------------
begin;
select tests.ok((select not public from storage.buckets where id = 'profile-photos'), 'profile-photos bucket is private');
select tests.ok((select file_size_limit from storage.buckets where id = 'profile-photos') = 2 * 1024 * 1024,
  'bucket limits uploads to 2 MB');
select tests.ok((select allowed_mime_types from storage.buckets where id = 'profile-photos')
  @> array['image/png', 'image/jpeg', 'image/webp']
  and cardinality((select allowed_mime_types from storage.buckets where id = 'profile-photos')) = 3,
  'bucket accepts only PNG, JPEG and WebP');
select tests.ok(networking.photo_path_event('e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/a.png')
  = 'e0000000-0000-4000-8000-000000000001', 'photo_path_event parses <event>/<attendee>/<file>');
select tests.ok(networking.photo_path_attendee('e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/a.png')
  = 'c0000000-0000-4000-8000-000000000001', 'photo_path_attendee parses the attendee folder');
select tests.ok(networking.photo_path_event('not-a-uuid/c0000000-0000-4000-8000-000000000001/a.png') is null, 'malformed event folder is null');
select tests.ok(networking.photo_path_event('e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/../x.png') is null,
  'path traversal is rejected');
select tests.ok(networking.photo_path_event('e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001') is null,
  'a path without a file name is rejected');
rollback;

-- ------------------------------------------------------------------------------------------
-- Upload: only into your own <event>/<attendee>/ folder
-- ------------------------------------------------------------------------------------------
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- Sample Attendee 01
insert into storage.objects (bucket_id, name, owner)
values ('profile-photos', 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/one.png',
  'b0000000-0000-4000-8000-000000000011');
select tests.ok(true, 'attendee uploads a photo into their own folder');
select tests.throws($$insert into storage.objects (bucket_id, name)
  values ('profile-photos', 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000002/x.png')$$,
  '42501', 'attendee cannot upload into another attendee''s folder');
select tests.throws($$insert into storage.objects (bucket_id, name)
  values ('profile-photos', 'e0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000001/x.png')$$,
  '42501', 'the event in the path must be the attendee''s own event');
select tests.throws($$insert into storage.objects (bucket_id, name) values ('profile-photos', 'loose-file.png')$$,
  '42501', 'files outside <event>/<attendee>/ are rejected');
select tests.throws($$insert into storage.objects (bucket_id, name)
  values ('other-bucket', 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/x.png')$$,
  '42501', 'the policies apply only to the profile-photos bucket');
delete from storage.objects where name = 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/one.png';
select tests.ok((select count(*) from storage.objects where bucket_id = 'profile-photos') = 0, 'attendee deletes their own photo');
rollback;

begin;
select tests.login_anon();
select tests.throws($$insert into storage.objects (bucket_id, name)
  values ('profile-photos', 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/x.png')$$,
  '42501', 'anon cannot upload');
select tests.throws('select * from storage.objects', '42501', 'anon cannot list storage objects');
select tests.throws($$select networking.can_read_profile_photo('x')$$, '42501', 'anon cannot call the storage helpers');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000021'); -- invited (not joined) as Sample Attendee 11
select tests.throws($$insert into storage.objects (bucket_id, name)
  values ('profile-photos', 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000011/x.png')$$,
  '42501', 'an invited (not joined) user cannot upload');
rollback;

-- ------------------------------------------------------------------------------------------
-- Read: attendees who can see the owner, and organizers of the event; nobody else
-- ------------------------------------------------------------------------------------------
begin;
-- fixtures written as the superuser (bypasses RLS)
insert into storage.objects (bucket_id, name) values
  ('profile-photos', 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/one.png'),
  ('profile-photos', 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000009/hidden.png'),
  ('profile-photos', 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000006/six.png');

select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01
select tests.ok((select count(*) from storage.objects where name like '%/c0000000-0000-4000-8000-000000000001/one.png') = 1,
  'attendee reads their own photo');
select tests.ok(networking.can_read_profile_photo('e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/one.png'),
  'can_read_profile_photo is true for the owner');
rollback;

begin;
insert into storage.objects (bucket_id, name) values
  ('profile-photos', 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/one.png'),
  ('profile-photos', 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000009/hidden.png'),
  ('profile-photos', 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000006/six.png');

select tests.login('b0000000-0000-4000-8000-000000000012'); -- attendee 02, same event
select tests.ok((select count(*) from storage.objects where name like '%/c0000000-0000-4000-8000-000000000001/one.png') = 1,
  'a joined attendee of the same event reads a visible attendee''s photo');
select tests.ok((select count(*) from storage.objects where name like '%/c0000000-0000-4000-8000-000000000009/hidden.png') = 0,
  'the photo of a hidden attendee is not readable by others');

select tests.login('b0000000-0000-4000-8000-000000000015'); -- attendee 05, blocked by 06
select tests.ok((select count(*) from storage.objects where name like '%/c0000000-0000-4000-8000-000000000006/six.png') = 0,
  'a blocked attendee cannot read the blocker''s photo');

select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer of event 1
select tests.ok((select count(*) from storage.objects where bucket_id = 'profile-photos') = 3,
  'organizers read every photo of their event');

select tests.login('b0000000-0000-4000-8000-000000000003'); -- owner of another organization
select tests.ok((select count(*) from storage.objects where bucket_id = 'profile-photos') = 0,
  'organizers of another organization cannot read the photos');

select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.ok((select count(*) from storage.objects where bucket_id = 'profile-photos') = 0,
  'platform admins cannot read profile photos');

select tests.login('b0000000-0000-4000-8000-000000000021'); -- invited, not joined
select tests.ok((select count(*) from storage.objects where bucket_id = 'profile-photos') = 0,
  'an invited (not joined) user cannot read photos');
rollback;

-- A user of another event cannot read this event's photos.
begin;
insert into storage.objects (bucket_id, name) values
  ('profile-photos', 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/one.png');
reset role;
update networking.events set join_mode = 'open' where id = 'e0000000-0000-4000-8000-000000000002';
update networking.events set status = 'open' where id = 'e0000000-0000-4000-8000-000000000002';
select tests.login('b0000000-0000-4000-8000-000000000004');
select networking.join_event('SUMMIT27') as other_attendee \gset
select tests.ok((select count(*) from storage.objects where bucket_id = 'profile-photos') = 0,
  'an attendee of another event cannot read this event''s photos');
select tests.throws(format($$insert into storage.objects (bucket_id, name)
  values ('profile-photos', 'e0000000-0000-4000-8000-000000000001/%s/x.png')$$, :'other_attendee'),
  '42501', 'an attendee of another event cannot upload into this event''s folder');
rollback;

-- Other attendees cannot delete someone else's photo.
begin;
insert into storage.objects (bucket_id, name) values
  ('profile-photos', 'e0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/one.png');
select tests.login('b0000000-0000-4000-8000-000000000012');
with d as (delete from storage.objects where bucket_id = 'profile-photos' returning 1)
select tests.ok((select count(*) from d) = 0, 'an attendee cannot delete another attendee''s photo');
rollback;

select 'done' as profile_photos_tests;
