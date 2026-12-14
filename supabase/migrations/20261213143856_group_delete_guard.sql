-- NET-03-3 Interests & intents (Test): a group that still has attendees cannot be deleted.
--
-- NET-03-2 let an organizer delete any group: its members silently lost their group and, once the
-- event had group rules, could neither send nor receive meeting requests. Found in the NET-03-3
-- security check: deleting a group is now refused with NW019 while any invited or joined attendee
-- is still in it. The organizer moves them to another group (or "No group") first.
--
--   * Only invited and joined attendees count. Removed attendees are not listed on the Groups &
--     rules page, so they could never be moved by hand; the foreign key still clears their group.
--   * Deleting an event or an organization cascades to its groups. The event row is already gone
--     at that point, so the guard lets the cascade through.
--   * SECURITY DEFINER with an empty search_path so the count is not filtered by RLS; the trigger
--     reveals only the fact that the group is in use, never who is in it.

create or replace function networking.attendee_groups_block_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from networking.events e where e.id = old.event_id) then
    return old;
  end if;

  if exists (
    select 1
    from networking.attendees a
    where a.event_id = old.event_id
      and a.group_id = old.id
      and a.status in ('invited', 'joined')
  ) then
    raise exception 'this group still has attendees' using errcode = 'NW019';
  end if;

  return old;
end;
$$;

create trigger attendee_groups_block_delete
  before delete on networking.attendee_groups
  for each row execute function networking.attendee_groups_block_delete();

revoke all on function networking.attendee_groups_block_delete() from public, anon, authenticated;
