-- Bug #92: a hidden attendee was still listed in the directory (and found by its search) for anyone
-- who shares a meeting request or meeting with them. JOURNEYS.md (journey 5, step 5) says hidden
-- means "gone from the directory and search for everyone but organizers; existing meetings stay".
--
-- `attendee_directory` / `can_see_attendee()` stay as they are: they decide who may SEE a person at
-- all, and the agenda, requests, chat headers, photos and the profile page opened from a meeting need
-- the meeting partner to stay visible there. Being LISTED is a narrower question, answered here:
--   can_list_attendee(attendee): organizer of the event; the caller themself; or someone the caller
--     may see (can_see_attendee rules) whose visibility is not 'hidden'.
--   directory_listing: the same safe columns as attendee_directory, filtered by can_list_attendee.
--     The people directory and its search read this view.

create or replace function networking.can_list_attendee(attendee uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from networking.attendees t
    where t.id = attendee
      and t.status = 'joined'
      and (
        networking.can_manage_event(t.event_id)
        or t.id = networking.my_attendee_id(t.event_id)
        or (
          t.visibility <> 'hidden'
          and networking._attendee_visible_to(networking.my_attendee_id(t.event_id), t.id)
        )
      )
  );
$$;

comment on function networking.can_list_attendee(uuid) is
  'True when the caller may find attendee `attendee` in the directory and its search: organizers of the event; self; otherwise as can_see_attendee() but never a hidden attendee (not even for people who share a request or meeting with them).';

revoke all on function networking.can_list_attendee(uuid) from public, anon;
grant execute on function networking.can_list_attendee(uuid) to authenticated, service_role;

-- Like attendee_directory, deliberately NOT security_invoker: it runs as the view owner and the
-- WHERE clause applies can_list_attendee() for the calling user (auth.uid() is still the caller's).
-- security_barrier keeps caller-supplied filters from being evaluated before that check.
create view networking.directory_listing
with (security_barrier = true)
as
select
  a.id,
  a.event_id,
  a.name,
  a.company,
  a.job_title,
  a.bio,
  a.photo_path,
  a.links,
  a.group_id,
  a.joined_at
from networking.attendees a
where a.status = 'joined'
  and networking.can_list_attendee(a.id);

comment on view networking.directory_listing is
  'Attendees the caller may find in the directory and search (can_list_attendee: hidden people only for organizers and themselves), without private columns. Use attendee_directory for people on the caller''s agenda, requests and chats.';

revoke all on networking.directory_listing from public, anon, authenticated;
grant select on networking.directory_listing to authenticated;
