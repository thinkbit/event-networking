-- NET-04-3: skip and save go through one RPC that checks the target, so every "no" has the same
-- answer. Before this, a target the caller could not use (another event, a made-up id, a hidden,
-- blocked or not-yet-joined attendee) only failed with a bare RLS error (42501), shown as "not
-- allowed". Now they all raise NW005 ("not found"), which does not tell the caller whether the
-- person exists in another event or is hidden from them.
--
-- networking.set_recommendation_action(p_event, p_other, p_action)
--   p_action 'saved' | 'skipped'  upsert the caller's row for p_other (the latest choice wins)
--   p_action 'unsaved'            delete the caller's SAVE of p_other (a skip stays a skip)
-- Checks, in this order:
--   1. the caller has joined p_event                                   -> NW003
--   2. p_action is one of the three values                             -> 22023
--   3. p_other is not the caller                                       -> NW003
--   4. p_other belongs to p_event (any status for 'unsaved', so a save of someone who has since
--      hidden their profile can still be removed); for 'saved' / 'skipped' p_other must also be
--      joined, not blocked either way and visible to the caller      -> NW005
-- The table's own RLS (insert/update: own rows and a visible person; select/delete: own rows only)
-- stays in place as a second line of defence for direct writes.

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

  if p_action is null or p_action not in ('saved', 'skipped', 'unsaved') then
    raise exception 'invalid action' using errcode = '22023';
  end if;

  if p_other is null or p_other = v_me then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  if p_action = 'unsaved' then
    if not exists (select 1 from networking.attendees a where a.id = p_other and a.event_id = p_event) then
      raise exception 'not found' using errcode = 'NW005';
    end if;
    delete from networking.recommendation_actions ra
    where ra.event_id = p_event
      and ra.attendee_id = v_me
      and ra.other_attendee_id = p_other
      and ra.action = 'saved';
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
  'Caller saves, skips or unsaves another attendee of the same event. A target that is in another event, does not exist, is not joined, is blocked or hidden from the caller raises NW005 (same answer for all). Errors: NW003, NW005, 22023.';

revoke all on function networking.set_recommendation_action(uuid, uuid, text) from public, anon;
grant execute on function networking.set_recommendation_action(uuid, uuid, text) to authenticated;
