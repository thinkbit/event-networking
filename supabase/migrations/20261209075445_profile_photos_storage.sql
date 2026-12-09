-- NET-02-1: private Storage bucket for attendee profile photos.
--
-- Object path: <event_id>/<attendee_id>/<file name>   (file name: letters, digits, dot, dash, underscore)
--   read   : organizers of the event, and attendees who may see that attendee (can_see_attendee:
--            same event, visibility and blocks applied; always the owner)
--   write  : only the attendee themself (their JOINED row of that event), into their own folder
--   delete : same as write (replacing a photo removes the old file)
-- The bucket is private (signed URLs only) and the database enforces 2 MB and PNG/JPEG/WebP.
-- anon gets nothing. The app stores the path in networking.attendees.photo_path.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'profile-photos', 'profile-photos', false, 2097152,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Path parsing. Returns null unless the name is exactly <uuid>/<uuid>/<file>, so a malformed name
-- never raises a cast error inside a policy (policies also run for other buckets' objects).
create or replace function networking.photo_path_event(object_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when object_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9._-]{1,120}$'
    then pg_catalog.split_part(object_name, '/', 1)::uuid
  end;
$$;

create or replace function networking.photo_path_attendee(object_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when networking.photo_path_event(object_name) is not null
    then pg_catalog.split_part(object_name, '/', 2)::uuid
  end;
$$;

-- Both answer only about the caller (auth.uid()), like the other policy helpers.
create or replace function networking.can_read_profile_photo(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from networking.attendees a
    where a.id = networking.photo_path_attendee(object_name)
      and a.event_id = networking.photo_path_event(object_name)
      and networking.can_see_attendee(a.id)
  );
$$;

create or replace function networking.can_write_profile_photo(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select networking.photo_path_attendee(object_name) is not null
    and networking.my_attendee_id(networking.photo_path_event(object_name))
        = networking.photo_path_attendee(object_name);
$$;

comment on function networking.can_read_profile_photo(text) is
  'True when the caller may read the profile photo at this Storage path: organizer of the event, or an attendee who can see the path''s attendee in the path''s event.';
comment on function networking.can_write_profile_photo(text) is
  'True when the Storage path is inside the caller''s own <event_id>/<attendee_id>/ folder (joined attendee).';

revoke all on function networking.photo_path_event(text) from public, anon;
revoke all on function networking.photo_path_attendee(text) from public, anon;
revoke all on function networking.can_read_profile_photo(text) from public, anon;
revoke all on function networking.can_write_profile_photo(text) from public, anon;
grant execute on function networking.photo_path_event(text) to authenticated, service_role;
grant execute on function networking.photo_path_attendee(text) to authenticated, service_role;
grant execute on function networking.can_read_profile_photo(text) to authenticated, service_role;
grant execute on function networking.can_write_profile_photo(text) to authenticated, service_role;

-- storage.objects already has RLS enabled by Supabase; one explicit policy per command.
drop policy if exists "profile_photos_select" on storage.objects;
create policy "profile_photos_select" on storage.objects for select to authenticated
  using (bucket_id = 'profile-photos' and networking.can_read_profile_photo(name));

drop policy if exists "profile_photos_insert_own" on storage.objects;
create policy "profile_photos_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'profile-photos' and networking.can_write_profile_photo(name));

drop policy if exists "profile_photos_update_own" on storage.objects;
create policy "profile_photos_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'profile-photos' and networking.can_write_profile_photo(name))
  with check (bucket_id = 'profile-photos' and networking.can_write_profile_photo(name));

drop policy if exists "profile_photos_delete_own" on storage.objects;
create policy "profile_photos_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'profile-photos' and networking.can_write_profile_photo(name));
