-- NET-04-2: skip and save on recommendations. No new tables: networking.recommendation_actions
-- (created in the data foundation, RLS on, private to the attendee) now gets used.
--
-- 1. Writes are tightened. The old insert/update policies only checked "my own row", so an attendee
--    could save or skip any attendee id of the event, including someone hidden from them. They now
--    also require networking.can_see_attendee(other_attendee_id). Select and delete stay "own rows
--    only" (an attendee can always remove a save or skip they made, even if the person is hidden
--    later). Nobody else reads these rows: not other attendees, not organizers, not platform admins.
-- 2. recommendation_candidates() (NET-04-1) leaves out everyone the caller already saved or skipped:
--    skip hides a person for that attendee, and a saved person moves to the Saved list.
-- 3. networking.saved_people(event) returns the caller's saved people who are still allowed to be
--    shown (joined, not hidden, not blocked, visible, group pair allowed either way), with their tag
--    ids per kind so the app can explain the match. A save never keeps showing someone who has since
--    blocked the caller, hidden their profile or left the event.

drop policy if exists "recommendation_actions_insert_own" on networking.recommendation_actions;
create policy "recommendation_actions_insert_own"
  on networking.recommendation_actions for insert to authenticated
  with check (networking.is_my_attendee(attendee_id) and networking.can_see_attendee(other_attendee_id));

drop policy if exists "recommendation_actions_update_own" on networking.recommendation_actions;
create policy "recommendation_actions_update_own"
  on networking.recommendation_actions for update to authenticated
  using (networking.is_my_attendee(attendee_id))
  with check (networking.is_my_attendee(attendee_id) and networking.can_see_attendee(other_attendee_id));

-- Same signature and columns as NET-04-1; adds the "not already saved or skipped" rule.
create or replace function networking.recommendation_candidates(p_event uuid)
returns table (
  attendee_id uuid,
  name text,
  company text,
  job_title text,
  photo_path text,
  group_id uuid,
  interest_ids uuid[],
  offer_ids uuid[],
  seek_ids uuid[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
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

  return query
  select
    a.id,
    a.name,
    a.company,
    a.job_title,
    a.photo_path,
    a.group_id,
    coalesce(pg_catalog.array_agg(t.tag_id order by t.tag_id) filter (where t.kind = 'interest'), '{}'::uuid[]),
    coalesce(pg_catalog.array_agg(t.tag_id order by t.tag_id) filter (where t.kind = 'offer'), '{}'::uuid[]),
    coalesce(pg_catalog.array_agg(t.tag_id order by t.tag_id) filter (where t.kind = 'seek'), '{}'::uuid[])
  from networking.attendees a
  left join networking.attendee_tags t on t.event_id = a.event_id and t.attendee_id = a.id
  where a.event_id = p_event
    and a.status = 'joined'
    and a.id <> v_me
    and a.visibility <> 'hidden'
    and not networking._is_blocked_between(v_me, a.id)
    and networking._is_match(v_me, a.id)
    and networking._attendee_visible_to(v_me, a.id)
    and not exists (
      select 1
      from networking.recommendation_actions ra
      where ra.attendee_id = v_me and ra.other_attendee_id = a.id
    )
  group by a.id, a.name, a.company, a.job_title, a.photo_path, a.group_id
  order by a.name, a.id;
end;
$$;

comment on function networking.recommendation_candidates(uuid) is
  'People the caller may be recommended in an event: joined, not the caller, not hidden, not blocked, group pair allowed either way, something in common, visible to the caller, and not already saved or skipped by the caller. With their tag ids per kind. Ranked by the app (scoreMatch). Errors: NW003 (caller has not joined the event).';

revoke all on function networking.recommendation_candidates(uuid) from public, anon;
grant execute on function networking.recommendation_candidates(uuid) to authenticated;

create or replace function networking.saved_people(p_event uuid)
returns table (
  attendee_id uuid,
  name text,
  company text,
  job_title text,
  photo_path text,
  group_id uuid,
  interest_ids uuid[],
  offer_ids uuid[],
  seek_ids uuid[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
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

  return query
  select
    a.id,
    a.name,
    a.company,
    a.job_title,
    a.photo_path,
    a.group_id,
    coalesce(pg_catalog.array_agg(t.tag_id order by t.tag_id) filter (where t.kind = 'interest'), '{}'::uuid[]),
    coalesce(pg_catalog.array_agg(t.tag_id order by t.tag_id) filter (where t.kind = 'offer'), '{}'::uuid[]),
    coalesce(pg_catalog.array_agg(t.tag_id order by t.tag_id) filter (where t.kind = 'seek'), '{}'::uuid[])
  from networking.recommendation_actions ra
  join networking.attendees a on a.event_id = ra.event_id and a.id = ra.other_attendee_id
  left join networking.attendee_tags t on t.event_id = a.event_id and t.attendee_id = a.id
  where ra.event_id = p_event
    and ra.attendee_id = v_me
    and ra.action = 'saved'
    and a.status = 'joined'
    and a.visibility <> 'hidden'
    and not networking._is_blocked_between(v_me, a.id)
    and (networking._group_pair_allowed(a.event_id, a.group_id, (select m.group_id from networking.attendees m where m.id = v_me))
      or networking._group_pair_allowed(a.event_id, (select m.group_id from networking.attendees m where m.id = v_me), a.group_id))
    and networking._attendee_visible_to(v_me, a.id)
  group by a.id, a.name, a.company, a.job_title, a.photo_path, a.group_id
  order by a.name, a.id;
end;
$$;

comment on function networking.saved_people(uuid) is
  'The caller''s saved people in an event who may still be shown (joined, not hidden, not blocked, visible, group pair allowed either way), with tag ids per kind. Errors: NW003 (caller has not joined the event).';

revoke all on function networking.saved_people(uuid) from public, anon;
grant execute on function networking.saved_people(uuid) to authenticated;
