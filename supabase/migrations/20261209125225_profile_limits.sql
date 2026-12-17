-- NET-02-3: profile limits the database must enforce itself (the API can be called without the app).
-- 1) bio length. The app limits a bio to 500 characters (src/lib/domain/profile-input.ts) but the
-- database allowed 1000, so a direct API request could store a longer one. Make the database
-- enforce the same limit. NOT VALID: rows saved earlier are left alone, every new or changed row
-- is checked.
alter table networking.attendees drop constraint attendees_bio_length;
alter table networking.attendees
  add constraint attendees_bio_length check (bio is null or char_length(bio) <= 500) not valid;

-- 2) photo_path is written by the attendee through the API. Without a check, anyone could point
-- their profile at another attendee's photo (<event_id>/<attendee_id>/<file>) and show it as their
-- own. Storage policies already confine uploads to the owner's folder; make the column match.
-- Only API callers (anon/authenticated) are checked, like the other guards in attendees_before_write,
-- so seeds and server-side maintenance keep working. Photo files are named <uuid>.<png|jpg|webp>.
create or replace function networking.attendees_photo_path_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.photo_path is not null
     and current_user in ('anon', 'authenticated')
     and new.photo_path !~ ('^' || new.event_id::text || '/' || new.id::text || '/[A-Za-z0-9._-]{1,120}$') then
    raise exception 'photo_path must point into the attendee''s own photo folder' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger attendees_photo_path_guard
  before insert or update of photo_path on networking.attendees
  for each row execute function networking.attendees_photo_path_guard();

revoke all on function networking.attendees_photo_path_guard() from public, anon;
