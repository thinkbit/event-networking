-- NET-04-5: organizer controls for matchmaking.
--
-- 1. networking.matchmaking_settings: one optional row per event with the weight (0 to 5) of each
--    scoring factor. No row = the defaults (2, 4, 1; the app multiplies by 5, which gives the 10, 20
--    and 5 points of NET-04-1, so nothing changes for existing events). Attendees of the event may
--    read it (their app ranks people with it); only owners and admins of the organization write it.
-- 2. networking.matchmaking_pins: "recommend this person to everyone in that group" (a sponsor to
--    all buyers). Only organizers read it (attendees learn about a pin only through featured_people()),
--    only owners and admins write it.
-- 3. The candidate lists move into internal functions that take the attendee they are for:
--      _recommendation_candidates_for(event, me, personal)  (same rows as NET-04-2)
--      _featured_people_for(event, me, personal)             (pinned people, whether or not they match)
--    personal = true  : the caller's own view (blocks, saves and skips apply).
--    personal = false : an organizer's preview. Blocks, saves and skips are private to the attendee
--                       and are NOT applied, so a preview never reveals them.
--    recommendation_candidates() keeps its signature and rows; featured_people() is new.
--    preview_recommendation_candidates() / preview_featured_people() are for organizers (any role).
-- No other table changes.

-- ---------------------------------------------------------------------------------------------
-- Weights
-- ---------------------------------------------------------------------------------------------
create table networking.matchmaking_settings (
  event_id uuid primary key references networking.events (id) on delete cascade,
  weight_shared_interest smallint not null default 2 check (weight_shared_interest between 0 and 5),
  weight_offer_meets_seek smallint not null default 4 check (weight_offer_meets_seek between 0 and 5),
  weight_group_pair smallint not null default 1 check (weight_group_pair between 0 and 5),
  updated_at timestamptz not null default now(),
  updated_by uuid references networking.profiles (id) on delete set null
);

comment on table networking.matchmaking_settings is
  'NET-04-5: weight 0-5 of each match factor for one event (no row = defaults 2, 4, 1; the app multiplies by 5). Read by the event''s attendees and organizers; written by owners and admins.';

alter table networking.matchmaking_settings enable row level security;

create policy "matchmaking_settings_select" on networking.matchmaking_settings for select to authenticated
  using (networking.can_manage_event(event_id) or networking.is_event_attendee(event_id) or (select networking.is_admin()));
create policy "matchmaking_settings_insert" on networking.matchmaking_settings for insert to authenticated
  with check (networking.has_org_role((select e.org_id from networking.events e where e.id = event_id), array['owner', 'admin']));
create policy "matchmaking_settings_update" on networking.matchmaking_settings for update to authenticated
  using (networking.has_org_role((select e.org_id from networking.events e where e.id = event_id), array['owner', 'admin']))
  with check (networking.has_org_role((select e.org_id from networking.events e where e.id = event_id), array['owner', 'admin']));
create policy "matchmaking_settings_delete" on networking.matchmaking_settings for delete to authenticated
  using (networking.has_org_role((select e.org_id from networking.events e where e.id = event_id), array['owner', 'admin']));

-- updated_at / updated_by come from the server, never from the client.
create or replace function networking.matchmaking_settings_stamp()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;

create trigger matchmaking_settings_stamp
  before insert or update on networking.matchmaking_settings
  for each row execute function networking.matchmaking_settings_stamp();

-- ---------------------------------------------------------------------------------------------
-- Pins
-- ---------------------------------------------------------------------------------------------
create table networking.matchmaking_pins (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  attendee_id uuid not null,
  to_group_id uuid not null,
  created_by uuid references networking.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint matchmaking_pins_event_id_id_key unique (event_id, id),
  constraint matchmaking_pins_once_key unique (event_id, attendee_id, to_group_id),
  constraint matchmaking_pins_attendee_fkey foreign key (event_id, attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint matchmaking_pins_group_fkey foreign key (event_id, to_group_id)
    references networking.attendee_groups (event_id, id) on delete cascade
);

comment on table networking.matchmaking_pins is
  'NET-04-5: attendee_id is recommended ("Featured") to everyone in group to_group_id. Organizers read, owners and admins write; attendees only see the result through featured_people().';

alter table networking.matchmaking_pins enable row level security;

create policy "matchmaking_pins_select" on networking.matchmaking_pins for select to authenticated
  using (networking.can_manage_event(event_id) or (select networking.is_admin()));
create policy "matchmaking_pins_insert" on networking.matchmaking_pins for insert to authenticated
  with check (networking.has_org_role((select e.org_id from networking.events e where e.id = event_id), array['owner', 'admin']));
-- No update: a pin is added or removed.
create policy "matchmaking_pins_delete" on networking.matchmaking_pins for delete to authenticated
  using (networking.has_org_role((select e.org_id from networking.events e where e.id = event_id), array['owner', 'admin']));

create or replace function networking.matchmaking_pins_stamp()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.created_by := (select auth.uid());
  return new;
end;
$$;

create trigger matchmaking_pins_stamp
  before insert on networking.matchmaking_pins
  for each row execute function networking.matchmaking_pins_stamp();

revoke update on networking.matchmaking_pins from authenticated;

-- ---------------------------------------------------------------------------------------------
-- Internal candidate functions (not granted to anyone but the definer wrappers)
-- ---------------------------------------------------------------------------------------------
create or replace function networking._recommendation_candidates_for(p_event uuid, p_me uuid, p_personal boolean)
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
language sql
stable
security definer
set search_path = ''
as $$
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
    and a.id <> p_me
    and a.visibility <> 'hidden'
    and networking._is_match(p_me, a.id)
    and (
      not p_personal
      or (
        not networking._is_blocked_between(p_me, a.id)
        and networking._attendee_visible_to(p_me, a.id)
        and not exists (
          select 1
          from networking.recommendation_actions ra
          where ra.attendee_id = p_me and ra.other_attendee_id = a.id
        )
      )
    )
  group by a.id, a.name, a.company, a.job_title, a.photo_path, a.group_id
  order by a.name, a.id;
$$;

create or replace function networking._featured_people_for(p_event uuid, p_me uuid, p_personal boolean)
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
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select m.group_id from networking.attendees m where m.id = p_me and m.event_id = p_event
  )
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
  from networking.matchmaking_pins f
  join networking.attendees a on a.event_id = f.event_id and a.id = f.attendee_id
  left join networking.attendee_tags t on t.event_id = a.event_id and t.attendee_id = a.id
  where f.event_id = p_event
    and f.to_group_id = (select me.group_id from me)
    and a.status = 'joined'
    and a.id <> p_me
    and a.visibility <> 'hidden'
    and (
      networking._group_pair_allowed(a.event_id, a.group_id, (select me.group_id from me))
      or networking._group_pair_allowed(a.event_id, (select me.group_id from me), a.group_id)
    )
    and (
      case
        when p_personal then
          not networking._is_blocked_between(p_me, a.id)
          and networking._attendee_visible_to(p_me, a.id)
          and not exists (
            select 1
            from networking.recommendation_actions ra
            where ra.attendee_id = p_me and ra.other_attendee_id = a.id
          )
        else
          a.visibility = 'everyone'
          or (a.visibility = 'matches' and (networking._is_match(p_me, a.id) or networking._have_meeting_link(p_me, a.id)))
      end
    )
  group by a.id, a.name, a.company, a.job_title, a.photo_path, a.group_id
  order by a.name, a.id;
$$;

revoke all on function networking._recommendation_candidates_for(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function networking._featured_people_for(uuid, uuid, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Public functions
-- ---------------------------------------------------------------------------------------------
-- Same signature and rows as NET-04-2; now a thin wrapper.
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

  return query select * from networking._recommendation_candidates_for(p_event, v_me, true);
end;
$$;

comment on function networking.recommendation_candidates(uuid) is
  'People the caller may be recommended in an event: joined, not the caller, not hidden, not blocked, group pair allowed either way, something in common, visible to the caller, and not already saved or skipped by the caller. With their tag ids per kind. Ranked by the app (scoreMatch). Errors: NW003 (caller has not joined the event).';

revoke all on function networking.recommendation_candidates(uuid) from public, anon;
grant execute on function networking.recommendation_candidates(uuid) to authenticated;

create or replace function networking.featured_people(p_event uuid)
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

  return query select * from networking._featured_people_for(p_event, v_me, true);
end;
$$;

comment on function networking.featured_people(uuid) is
  'People the organizers pinned to the caller''s group, who may be shown to the caller: joined, not the caller, not hidden, not blocked, visible, group pair allowed either way, not already saved or skipped. They need not match. Errors: NW003 (caller has not joined the event).';

revoke all on function networking.featured_people(uuid) from public, anon;
grant execute on function networking.featured_people(uuid) to authenticated;

-- Organizer preview of one attendee's lists (any organizer role of the event's organization).
create or replace function networking.preview_recommendation_candidates(p_event uuid, p_attendee uuid)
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
begin
  if (select auth.uid()) is null or not networking.can_manage_event(p_event) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;
  if p_attendee is null or not exists (
    select 1 from networking.attendees a where a.id = p_attendee and a.event_id = p_event and a.status = 'joined'
  ) then
    raise exception 'not found' using errcode = 'NW005';
  end if;

  return query select * from networking._recommendation_candidates_for(p_event, p_attendee, false);
end;
$$;

comment on function networking.preview_recommendation_candidates(uuid, uuid) is
  'Organizers: the people recommendation_candidates() would offer p_attendee (a joined attendee of the event), WITHOUT their private blocks, saves and skips. Errors: NW003 (not an organizer of the event), NW005 (not a joined attendee of the event).';

revoke all on function networking.preview_recommendation_candidates(uuid, uuid) from public, anon;
grant execute on function networking.preview_recommendation_candidates(uuid, uuid) to authenticated;

create or replace function networking.preview_featured_people(p_event uuid, p_attendee uuid)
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
begin
  if (select auth.uid()) is null or not networking.can_manage_event(p_event) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;
  if p_attendee is null or not exists (
    select 1 from networking.attendees a where a.id = p_attendee and a.event_id = p_event and a.status = 'joined'
  ) then
    raise exception 'not found' using errcode = 'NW005';
  end if;

  return query select * from networking._featured_people_for(p_event, p_attendee, false);
end;
$$;

comment on function networking.preview_featured_people(uuid, uuid) is
  'Organizers: the pinned people featured_people() would show p_attendee, WITHOUT their private blocks, saves and skips. Errors: NW003, NW005.';

revoke all on function networking.preview_featured_people(uuid, uuid) from public, anon;
grant execute on function networking.preview_featured_people(uuid, uuid) to authenticated;
