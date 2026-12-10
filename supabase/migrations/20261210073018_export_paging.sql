-- NET-08-3: the CSV exports page through large events.
--
-- Problem (NET-08-2): export_attendees / export_meetings / export_feedback returned every row in one
-- call, but the Data API returns at most `max_rows` (1000, supabase/config.jsonc) rows per call, so
-- an event with more than 1,000 attendees would have been exported SILENTLY TRUNCATED.
--
-- Fix: each function takes a page (p_limit, p_offset) and the route reads page after page.
--   * p_limit is clamped to 1..1000, p_offset to >= 0; the order is total (ends with the row id),
--     so pages never overlap or skip a row.
--   * The audit_log row is written by the FIRST page only (p_offset = 0), with the total row count:
--     one export = one audit row, however many pages it takes. A refused call writes nothing.
--   * Checks are unchanged: owner/admin of the event's organization (NW003), anon has no grant,
--     no badge codes, messages or contact notes.
-- Calling without paging arguments returns the first page (the signature keeps working).

drop function networking.export_attendees(uuid);
drop function networking.export_meetings(uuid);
drop function networking.export_feedback(uuid);

create function networking.export_attendees(p_event uuid, p_limit integer default 1000, p_offset integer default 0)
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
  v_limit integer := least(greatest(coalesce(p_limit, 1000), 1), 1000);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  select e.org_id, e.time_zone into v_org, v_tz from networking.events e where e.id = p_event;
  if v_uid is null or not found or not networking.has_org_role(v_org, array['owner', 'admin']) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  if v_offset = 0 then
    select pg_catalog.count(*) into v_rows from networking.attendees a where a.event_id = p_event;
    insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, after)
    values (v_org, p_event, v_uid, 'export.attendees', 'attendees',
            pg_catalog.jsonb_build_object('rows', v_rows, 'time_zone', v_tz));
  end if;

  return query
  select a.name, a.email, a.company, a.job_title, g.name, a.status, a.visibility, a.joined_at, v_tz
  from networking.attendees a
  left join networking.attendee_groups g on g.event_id = a.event_id and g.id = a.group_id
  where a.event_id = p_event
  order by a.name, a.email, a.id
  limit v_limit offset v_offset;
end;
$$;

create function networking.export_meetings(p_event uuid, p_limit integer default 1000, p_offset integer default 0)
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
  v_limit integer := least(greatest(coalesce(p_limit, 1000), 1), 1000);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  select e.org_id, e.time_zone into v_org, v_tz from networking.events e where e.id = p_event;
  if v_uid is null or not found or not networking.has_org_role(v_org, array['owner', 'admin']) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  if v_offset = 0 then
    select pg_catalog.count(*) into v_rows from networking.meetings m where m.event_id = p_event;
    insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, after)
    values (v_org, p_event, v_uid, 'export.meetings', 'meetings',
            pg_catalog.jsonb_build_object('rows', v_rows, 'time_zone', v_tz));
  end if;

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
  order by s.starts_at, l.sort_order, l.name, m.id
  limit v_limit offset v_offset;
end;
$$;

create function networking.export_feedback(p_event uuid, p_limit integer default 1000, p_offset integer default 0)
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
  v_limit integer := least(greatest(coalesce(p_limit, 1000), 1), 1000);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  select e.org_id, e.time_zone into v_org, v_tz from networking.events e where e.id = p_event;
  if v_uid is null or not found or not networking.has_org_role(v_org, array['owner', 'admin']) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  if v_offset = 0 then
    select pg_catalog.count(*) into v_rows from networking.meeting_feedback f where f.event_id = p_event;
    insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, after)
    values (v_org, p_event, v_uid, 'export.feedback', 'meeting_feedback',
            pg_catalog.jsonb_build_object('rows', v_rows, 'time_zone', v_tz));
  end if;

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
  order by s.starts_at, l.name, m.id, fa.name, f.attendee_id
  limit v_limit offset v_offset;
end;
$$;

comment on function networking.export_attendees(uuid, integer, integer) is
  'One page (max 1000) of the attendee CSV export, no badge codes. Owner/admin only (NW003); the first page (offset 0) writes the audit_log row export.attendees.';
comment on function networking.export_meetings(uuid, integer, integer) is
  'One page (max 1000) of the meetings CSV export. Owner/admin only (NW003); the first page (offset 0) writes the audit_log row export.meetings.';
comment on function networking.export_feedback(uuid, integer, integer) is
  'One page (max 1000) of the feedback CSV export (no messages, no contact notes). Owner/admin only (NW003); the first page (offset 0) writes the audit_log row export.feedback.';

revoke all on function networking.export_attendees(uuid, integer, integer) from public, anon;
revoke all on function networking.export_meetings(uuid, integer, integer) from public, anon;
revoke all on function networking.export_feedback(uuid, integer, integer) from public, anon;
grant execute on function networking.export_attendees(uuid, integer, integer) to authenticated;
grant execute on function networking.export_meetings(uuid, integer, integer) to authenticated;
grant execute on function networking.export_feedback(uuid, integer, integer) to authenticated;
