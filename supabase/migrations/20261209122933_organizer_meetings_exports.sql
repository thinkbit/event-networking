-- NET-08-2: organizer meetings table, meeting outcomes and CSV export data.
--
-- No new tables (so no new RLS policies). Five SECURITY DEFINER RPCs that check the caller first,
-- like networking.event_dashboard():
--   event_meetings(event, day, status, location, group, limit, offset)
--       Meetings of ONE event with filters, paginated in the database (total_count on each row).
--       Any org role of the event's org (owner, admin, staff).
--   mark_meeting_outcome(meeting, 'held' | 'no_show')
--       Organizers mark a meeting held or no-show (corrections held <-> no_show are allowed;
--       cancelled meetings cannot be marked, NW004). Writes an audit_log row. The dashboard counts
--       from the same table, so it updates by itself.
--   export_attendees(event) / export_meetings(event) / export_feedback(event)
--       Rows for the CSV exports. Owner/admin only (they contain emails). Each call writes an
--       audit_log row (actor, action 'export.<kind>', event, row count) in the SAME transaction
--       as the read, so there is no export without a log row. They never read messages, contacts
--       or contact notes, and never return badge codes.
-- "Day" is meeting_windows.day of the meeting's slot (same rule as event_dashboard()).

create or replace function networking.event_meetings(
  p_event uuid,
  p_day date default null,
  p_status text default null,
  p_location uuid default null,
  p_group uuid default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  meeting_id uuid,
  day date,
  starts_at timestamptz,
  ends_at timestamptz,
  location_id uuid,
  location_name text,
  status text,
  attendee_a_id uuid,
  attendee_a_name text,
  attendee_a_company text,
  attendee_a_group text,
  attendee_b_id uuid,
  attendee_b_name text,
  attendee_b_company text,
  attendee_b_group text,
  booked_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if (select auth.uid()) is null or not networking.can_manage_event(p_event) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;
  if p_status is not null and p_status not in ('scheduled', 'cancelled', 'held', 'no_show') then
    raise exception 'unknown meeting status' using errcode = '22023';
  end if;

  return query
  select
    m.id, w.day, s.starts_at, s.ends_at, m.location_id, l.name, m.status,
    a.id, a.name, a.company, ga.name,
    b.id, b.name, b.company, gb.name,
    m.created_at,
    pg_catalog.count(*) over ()
  from networking.meetings m
  join networking.slots s on s.event_id = m.event_id and s.id = m.slot_id
  join networking.meeting_windows w on w.event_id = s.event_id and w.id = s.window_id
  join networking.locations l on l.event_id = m.event_id and l.id = m.location_id
  join networking.attendees a on a.event_id = m.event_id and a.id = m.attendee_a
  join networking.attendees b on b.event_id = m.event_id and b.id = m.attendee_b
  left join networking.attendee_groups ga on ga.event_id = a.event_id and ga.id = a.group_id
  left join networking.attendee_groups gb on gb.event_id = b.event_id and gb.id = b.group_id
  where m.event_id = p_event
    and (p_day is null or w.day = p_day)
    and (p_status is null or m.status = p_status)
    and (p_location is null or m.location_id = p_location)
    and (p_group is null or a.group_id = p_group or b.group_id = p_group)
  order by s.starts_at, l.sort_order, l.name, m.id
  limit v_limit offset v_offset;
end;
$$;

comment on function networking.event_meetings(uuid, date, text, uuid, uuid, integer, integer) is
  'Organizer meetings table: meetings of one event, filtered by day / status / location / attendee group (either attendee), paginated. NW003 unless the caller manages the event.';

create or replace function networking.mark_meeting_outcome(p_meeting uuid, p_status text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_event uuid;
  v_org uuid;
  v_old text;
begin
  if v_uid is null then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;
  if p_status is null or p_status not in ('held', 'no_show') then
    raise exception 'outcome must be held or no_show' using errcode = '22023';
  end if;

  select m.event_id, e.org_id, m.status
    into v_event, v_org, v_old
  from networking.meetings m
  join networking.events e on e.id = m.event_id
  where m.id = p_meeting
  for update of m;

  -- Unknown and foreign meetings answer the same way.
  if not found or not networking.can_manage_event(v_event) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;
  if v_old = 'cancelled' then
    raise exception 'a cancelled meeting cannot be marked' using errcode = 'NW004';
  end if;
  if v_old = p_status then
    return v_old; -- already marked: nothing to change, nothing to log
  end if;

  update networking.meetings set status = p_status where id = p_meeting;

  insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, target_id, before, after)
  values (
    v_org, v_event, v_uid, 'meeting.' || p_status, 'meetings', p_meeting,
    pg_catalog.jsonb_build_object('status', v_old),
    pg_catalog.jsonb_build_object('status', p_status)
  );

  return p_status;
end;
$$;

comment on function networking.mark_meeting_outcome(uuid, text) is
  'Organizers (any org role) mark a meeting held or no_show; held <-> no_show corrections allowed; cancelled meetings are NW004. Logs meeting.held / meeting.no_show.';

-- ------------------------------------------------------------------------------------------
-- CSV export data (owner/admin only; every call is logged)
-- ------------------------------------------------------------------------------------------

create or replace function networking.export_attendees(p_event uuid)
returns table (
  name text,
  email text,
  company text,
  job_title text,
  group_name text,
  status text,
  visibility text,
  joined_at timestamptz,
  time_zone text
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_org uuid;
  v_tz text;
  v_rows bigint;
begin
  select e.org_id, e.time_zone into v_org, v_tz from networking.events e where e.id = p_event;
  if v_uid is null or not found or not networking.has_org_role(v_org, array['owner', 'admin']) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  select pg_catalog.count(*) into v_rows from networking.attendees a where a.event_id = p_event;
  insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, after)
  values (v_org, p_event, v_uid, 'export.attendees', 'attendees',
          pg_catalog.jsonb_build_object('rows', v_rows, 'time_zone', v_tz));

  return query
  select a.name, a.email, a.company, a.job_title, g.name, a.status, a.visibility, a.joined_at, v_tz
  from networking.attendees a
  left join networking.attendee_groups g on g.event_id = a.event_id and g.id = a.group_id
  where a.event_id = p_event
  order by a.name, a.email;
end;
$$;

create or replace function networking.export_meetings(p_event uuid)
returns table (
  meeting_id uuid,
  day date,
  starts_at timestamptz,
  ends_at timestamptz,
  time_zone text,
  location_name text,
  status text,
  source text,
  attendee_a_name text,
  attendee_a_email text,
  attendee_a_company text,
  attendee_a_group text,
  attendee_b_name text,
  attendee_b_email text,
  attendee_b_company text,
  attendee_b_group text,
  booked_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_org uuid;
  v_tz text;
  v_rows bigint;
begin
  select e.org_id, e.time_zone into v_org, v_tz from networking.events e where e.id = p_event;
  if v_uid is null or not found or not networking.has_org_role(v_org, array['owner', 'admin']) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  select pg_catalog.count(*) into v_rows from networking.meetings m where m.event_id = p_event;
  insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, after)
  values (v_org, p_event, v_uid, 'export.meetings', 'meetings',
          pg_catalog.jsonb_build_object('rows', v_rows, 'time_zone', v_tz));

  return query
  select
    m.id, w.day, s.starts_at, s.ends_at, v_tz, l.name, m.status,
    case when m.request_id is null then 'organizer' else 'request' end,
    a.name, a.email, a.company, ga.name,
    b.name, b.email, b.company, gb.name,
    m.created_at
  from networking.meetings m
  join networking.slots s on s.event_id = m.event_id and s.id = m.slot_id
  join networking.meeting_windows w on w.event_id = s.event_id and w.id = s.window_id
  join networking.locations l on l.event_id = m.event_id and l.id = m.location_id
  join networking.attendees a on a.event_id = m.event_id and a.id = m.attendee_a
  join networking.attendees b on b.event_id = m.event_id and b.id = m.attendee_b
  left join networking.attendee_groups ga on ga.event_id = a.event_id and ga.id = a.group_id
  left join networking.attendee_groups gb on gb.event_id = b.event_id and gb.id = b.group_id
  where m.event_id = p_event
  order by s.starts_at, l.sort_order, l.name, m.id;
end;
$$;

create or replace function networking.export_feedback(p_event uuid)
returns table (
  meeting_id uuid,
  day date,
  starts_at timestamptz,
  time_zone text,
  location_name text,
  meeting_status text,
  attendee_name text,
  attendee_email text,
  other_attendee_name text,
  useful boolean,
  happened boolean,
  note text,
  submitted_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_org uuid;
  v_tz text;
  v_rows bigint;
begin
  select e.org_id, e.time_zone into v_org, v_tz from networking.events e where e.id = p_event;
  if v_uid is null or not found or not networking.has_org_role(v_org, array['owner', 'admin']) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  select pg_catalog.count(*) into v_rows from networking.meeting_feedback f where f.event_id = p_event;
  insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, after)
  values (v_org, p_event, v_uid, 'export.feedback', 'meeting_feedback',
          pg_catalog.jsonb_build_object('rows', v_rows, 'time_zone', v_tz));

  return query
  select
    m.id, w.day, s.starts_at, v_tz, l.name, m.status,
    fa.name, fa.email,
    case when f.attendee_id = m.attendee_a then b.name else a.name end,
    f.useful, f.happened, f.note, f.created_at
  from networking.meeting_feedback f
  join networking.meetings m on m.event_id = f.event_id and m.id = f.meeting_id
  join networking.slots s on s.event_id = m.event_id and s.id = m.slot_id
  join networking.meeting_windows w on w.event_id = s.event_id and w.id = s.window_id
  join networking.locations l on l.event_id = m.event_id and l.id = m.location_id
  join networking.attendees a on a.event_id = m.event_id and a.id = m.attendee_a
  join networking.attendees b on b.event_id = m.event_id and b.id = m.attendee_b
  join networking.attendees fa on fa.event_id = f.event_id and fa.id = f.attendee_id
  where f.event_id = p_event
  order by s.starts_at, l.name, m.id, fa.name;
end;
$$;

comment on function networking.export_attendees(uuid) is
  'CSV export rows (no badge codes). Owner/admin only (NW003); writes an audit_log row export.attendees.';
comment on function networking.export_meetings(uuid) is
  'CSV export rows. Owner/admin only (NW003); writes an audit_log row export.meetings.';
comment on function networking.export_feedback(uuid) is
  'CSV export rows (no messages, no contact notes). Owner/admin only (NW003); writes an audit_log row export.feedback.';

revoke all on function networking.event_meetings(uuid, date, text, uuid, uuid, integer, integer) from public, anon;
revoke all on function networking.mark_meeting_outcome(uuid, text) from public, anon;
revoke all on function networking.export_attendees(uuid) from public, anon;
revoke all on function networking.export_meetings(uuid) from public, anon;
revoke all on function networking.export_feedback(uuid) from public, anon;
grant execute on function networking.event_meetings(uuid, date, text, uuid, uuid, integer, integer) to authenticated;
grant execute on function networking.mark_meeting_outcome(uuid, text) to authenticated;
grant execute on function networking.export_attendees(uuid) to authenticated;
grant execute on function networking.export_meetings(uuid) to authenticated;
grant execute on function networking.export_feedback(uuid) to authenticated;
