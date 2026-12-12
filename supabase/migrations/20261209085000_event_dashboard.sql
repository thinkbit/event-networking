-- NET-08-1: organizer dashboard figures, computed in the database.
--
-- One RPC, no new tables (so no new RLS policies): networking.event_dashboard(event) returns the
-- dashboard figures for ONE event, as a row for "all days" (day is null) followed by one row per
-- event day. The app never loads attendee, request or meeting rows into the browser.
--
-- Access: SECURITY DEFINER (it counts attendee_tags and attendees, which organizers may read, but
-- the aggregate must not depend on per-row RLS evaluation), so the caller is checked first with
-- networking.can_manage_event(): organizers of the event's org only. Attendees, other orgs and
-- platform admins get NW003.
--
-- How each figure is attributed to a day ("event day" = the local day of a meeting window in the
-- event time zone, meeting_windows.day):
--   attendees_joined    joined attendees whose joined_at is on or before that day (local time);
--                       the all-days row counts every joined attendee
--   profiles_completed  of those attendees, the ones whose profile is complete NOW (8 items, same
--                       rule as profileCompleteness() in src/lib/domain/profile.ts; completeness
--                       has no history, so past days use today's state)
--   requests_sent       meeting requests (any status) for a slot of that day
--   requests_accepted   of those, status = 'accepted'
--   meetings_booked     meetings in a slot of that day that were not cancelled
--                       (scheduled, held or no_show)
--   meetings_held       of those, status = 'held'
-- Acceptance rate = requests_accepted / requests_sent (computed in src/lib/domain/dashboard.ts).

create or replace function networking.event_dashboard(p_event uuid)
returns table (
  day date,
  attendees_joined integer,
  profiles_completed integer,
  requests_sent integer,
  requests_accepted integer,
  meetings_booked integer,
  meetings_held integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_tz text;
  v_starts date;
  v_ends date;
begin
  if (select auth.uid()) is null or not networking.can_manage_event(p_event) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  select e.time_zone, e.starts_on, e.ends_on
    into v_tz, v_starts, v_ends
  from networking.events e
  where e.id = p_event;

  return query
  with days as (
    -- null = "all days", then every event day plus any window day outside the event dates
    select null::date as d
    union all
    select x.d
    from (
      select g::date as d
      from pg_catalog.generate_series(v_starts::timestamp, v_ends::timestamp, interval '1 day') g
      union
      select w.day
      from networking.meeting_windows w
      where w.event_id = p_event
    ) x
  ),
  att as (
    select
      (coalesce(a.joined_at, a.created_at) at time zone v_tz)::date as joined_day,
      (
        a.name ~ '\S'
        and coalesce(a.job_title, '') ~ '\S'
        and coalesce(a.company, '') ~ '\S'
        and pg_catalog.char_length(pg_catalog.regexp_replace(coalesce(a.bio, ''), '^\s+|\s+$', '', 'g')) >= 20
        and coalesce(a.photo_path, '') ~ '\S'
        and pg_catalog.jsonb_array_length(a.links) > 0
        and exists (
          select 1 from networking.attendee_tags t
          where t.attendee_id = a.id and t.kind = 'interest'
        )
        and exists (
          select 1 from networking.attendee_tags t
          where t.attendee_id = a.id and t.kind in ('offer', 'seek')
        )
      ) as complete
    from networking.attendees a
    where a.event_id = p_event and a.status = 'joined'
  ),
  req as (
    select
      w.day as d,
      pg_catalog.count(*)::integer as sent,
      (pg_catalog.count(*) filter (where r.status = 'accepted'))::integer as accepted
    from networking.meeting_requests r
    join networking.slots s on s.event_id = r.event_id and s.id = r.slot_id
    join networking.meeting_windows w on w.event_id = s.event_id and w.id = s.window_id
    where r.event_id = p_event
    group by w.day
  ),
  mtg as (
    select
      w.day as d,
      (pg_catalog.count(*) filter (where m.status <> 'cancelled'))::integer as booked,
      (pg_catalog.count(*) filter (where m.status = 'held'))::integer as held
    from networking.meetings m
    join networking.slots s on s.event_id = m.event_id and s.id = m.slot_id
    join networking.meeting_windows w on w.event_id = s.event_id and w.id = s.window_id
    where m.event_id = p_event
    group by w.day
  )
  select
    days.d,
    (select pg_catalog.count(*) from att
      where days.d is null or att.joined_day <= days.d)::integer,
    (select pg_catalog.count(*) from att
      where att.complete and (days.d is null or att.joined_day <= days.d))::integer,
    coalesce((select pg_catalog.sum(req.sent) from req
      where days.d is null or req.d = days.d), 0)::integer,
    coalesce((select pg_catalog.sum(req.accepted) from req
      where days.d is null or req.d = days.d), 0)::integer,
    coalesce((select pg_catalog.sum(mtg.booked) from mtg
      where days.d is null or mtg.d = days.d), 0)::integer,
    coalesce((select pg_catalog.sum(mtg.held) from mtg
      where days.d is null or mtg.d = days.d), 0)::integer
  from days
  order by days.d nulls first;
end;
$$;

comment on function networking.event_dashboard(uuid) is
  'Organizer dashboard figures for one event: a row for all days (day is null) then one row per event day. Caller must manage the event (NW003 otherwise). See the migration header for how each figure is attributed to a day.';

revoke all on function networking.event_dashboard(uuid) from public, anon;
grant execute on function networking.event_dashboard(uuid) to authenticated;
