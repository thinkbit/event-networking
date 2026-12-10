-- NET-04-4: Skip can be undone for a few seconds from a toast. set_recommendation_action() (NET-04-3)
-- gets a fourth action, 'unskipped', which deletes the caller's SKIP of that person (a save stays a
-- save). Same checks and the same answers as 'unsaved': the caller has joined the event (NW003), the
-- person is not the caller (NW003), the person belongs to the event (NW005). No new tables, so no
-- new RLS policies; the table's own policies stay as they are.

create or replace function networking.set_recommendation_action(p_event uuid, p_other uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  v_me := networking.my_attendee_id(p_event);
  if v_me is null then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  if p_action is null or p_action not in ('saved', 'skipped', 'unsaved', 'unskipped') then
    raise exception 'invalid action' using errcode = '22023';
  end if;

  if p_other is null or p_other = v_me then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  -- Undoing a save or a skip only needs the person to be in the event, so it still works after
  -- they hid their profile.
  if p_action in ('unsaved', 'unskipped') then
    if not exists (select 1 from networking.attendees a where a.id = p_other and a.event_id = p_event) then
      raise exception 'not found' using errcode = 'NW005';
    end if;
    delete from networking.recommendation_actions ra
    where ra.event_id = p_event
      and ra.attendee_id = v_me
      and ra.other_attendee_id = p_other
      and ra.action = case p_action when 'unsaved' then 'saved' else 'skipped' end;
    return;
  end if;

  if not exists (
    select 1
    from networking.attendees a
    where a.id = p_other
      and a.event_id = p_event
      and a.status = 'joined'
      and networking._attendee_visible_to(v_me, a.id)
  ) then
    raise exception 'not found' using errcode = 'NW005';
  end if;

  insert into networking.recommendation_actions as ra (event_id, attendee_id, other_attendee_id, action)
  values (p_event, v_me, p_other, p_action)
  on conflict (attendee_id, other_attendee_id) do update set action = excluded.action;
end;
$$;

comment on function networking.set_recommendation_action(uuid, uuid, text) is
  'Caller saves, skips, unsaves or unskips another attendee of the same event. A target that is in another event, does not exist, is not joined, is blocked or hidden from the caller raises NW005 (same answer for all; unsave and unskip only need the person to be in the event). Errors: NW003, NW005, 22023.';

revoke all on function networking.set_recommendation_action(uuid, uuid, text) from public, anon;
grant execute on function networking.set_recommendation_action(uuid, uuid, text) to authenticated;
