-- NET-05-5 Slots & locations (Stretch): breaks inside a meeting window, set from the organizer screen.
--
--   * save_meeting_window() takes the window's breaks as local "HH:mm" times
--     (p_breaks = [{"start": "10:30", "end": "10:45"}, ...]) and stores them in
--     meeting_windows.breaks as instants ({"start_at", "end_at"}), in the same transaction as the
--     window and generate_slots(). generate_slots() already skips breaks (data foundation).
--     p_breaks null keeps the window's breaks (none for a new window), so existing six-argument
--     calls behave as before.
--   * Each break must end after it starts and lie inside the window; breaks never overlap each other
--     (new trigger meeting_windows_breaks_no_overlap, also for direct API writes); at most 20
--     (meeting_windows_breaks_max, NET-05-3); the breaks must leave at least one slot. All 23514.
--   * Changing the breaks of a window with meetings or requests is already refused (NW004,
--     meeting_windows_guard_bookings compares the breaks column).
--
-- Reserved locations need no schema change: locations.reserved_group_id (data foundation) is set by
-- organizers through RLS (can_manage_event; the composite FK keeps the group in the same event), and
-- accept_meeting_request(), propose_new_time() and organizer_book_meeting() already only give a
-- reserved location to a meeting with someone in that group, and prefer it to an unreserved one.
-- Tests: supabase/tests/slots_locations_stretch.test.sql.

-- ---------------------------------------------------------------------------------------------
-- Breaks of one window never overlap each other (touching is fine)
-- ---------------------------------------------------------------------------------------------
create or replace function networking.meeting_windows_breaks_no_overlap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if jsonb_typeof(new.breaks) = 'array' and exists (
    select 1
    from jsonb_array_elements(new.breaks) with ordinality a (b, i)
    join jsonb_array_elements(new.breaks) with ordinality c (b, j) on c.j > a.i
    where (a.b ->> 'start_at')::timestamptz < (c.b ->> 'end_at')::timestamptz
      and (c.b ->> 'start_at')::timestamptz < (a.b ->> 'end_at')::timestamptz
  ) then
    raise exception 'breaks of a meeting window must not overlap' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Name sorts after meeting_windows_validate, which checks each break's shape first.
create trigger meeting_windows_validate_breaks
  before insert or update of breaks on networking.meeting_windows
  for each row execute function networking.meeting_windows_breaks_no_overlap();

revoke all on function networking.meeting_windows_breaks_no_overlap() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- save_meeting_window with breaks
-- ---------------------------------------------------------------------------------------------
drop function networking.save_meeting_window(uuid, uuid, date, time, time, integer);

create function networking.save_meeting_window(
  p_event_id uuid,
  p_window_id uuid,
  p_day date,
  p_start_time time,
  p_end_time time,
  p_slot_minutes integer,
  p_breaks jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_time_zone text;
  v_start timestamptz;
  v_end timestamptz;
  v_id uuid;
  v_break jsonb;
  v_break_start time;
  v_break_end time;
  v_breaks jsonb := '[]'::jsonb;
  v_count integer;
begin
  if (select auth.uid()) is null or not networking.can_manage_event(p_event_id) then
    raise exception 'only organizers of this event can change meeting windows' using errcode = 'NW003';
  end if;

  select e.time_zone into v_time_zone from networking.events e where e.id = p_event_id;
  if not found then
    raise exception 'event not found' using errcode = 'NW005';
  end if;

  if p_day is null or p_start_time is null or p_end_time is null or p_slot_minutes is null then
    raise exception 'day, start, end and slot length are required' using errcode = '23514';
  end if;
  if p_end_time <= p_start_time then
    raise exception 'the window must end after it starts' using errcode = '23514';
  end if;

  v_start := (p_day + p_start_time) at time zone v_time_zone;
  v_end := (p_day + p_end_time) at time zone v_time_zone;

  -- Breaks: local "HH:mm" times inside the window, stored as instants.
  if p_breaks is not null then
    if pg_catalog.jsonb_typeof(p_breaks) <> 'array' then
      raise exception 'breaks must be a list' using errcode = '23514';
    end if;
    if pg_catalog.jsonb_array_length(p_breaks) > 20 then
      raise exception 'a meeting window can have at most 20 breaks' using errcode = '23514';
    end if;
    for v_break in select value from pg_catalog.jsonb_array_elements(p_breaks) loop
      if pg_catalog.jsonb_typeof(v_break) <> 'object'
         or coalesce(v_break ->> 'start', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
         or coalesce(v_break ->> 'end', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
        raise exception 'each break needs a start and an end (HH:mm)' using errcode = '23514';
      end if;
      v_break_start := (v_break ->> 'start')::time;
      v_break_end := (v_break ->> 'end')::time;
      if v_break_end <= v_break_start or v_break_start < p_start_time or v_break_end > p_end_time then
        raise exception 'each break must end after it starts and lie inside the window' using errcode = '23514';
      end if;
      v_breaks := v_breaks || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'start_at', (p_day + v_break_start) at time zone v_time_zone,
        'end_at', (p_day + v_break_end) at time zone v_time_zone
      ));
    end loop;
  end if;

  if p_window_id is null then
    insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes, breaks)
    values (p_event_id, p_day, v_start, v_end, p_slot_minutes, v_breaks)
    returning id into v_id;
  else
    update networking.meeting_windows w
    set day = p_day, start_at = v_start, end_at = v_end, slot_minutes = p_slot_minutes,
        breaks = case when p_breaks is null then w.breaks else v_breaks end
    where w.id = p_window_id and w.event_id = p_event_id
    returning w.id into v_id;
    if v_id is null then
      raise exception 'meeting window not found' using errcode = 'NW005';
    end if;
  end if;

  v_count := networking.generate_slots(v_id);
  if v_count = 0 then
    raise exception 'the breaks leave no meeting slot in this window' using errcode = '23514';
  end if;
  return v_id;
end;
$$;

comment on function networking.save_meeting_window(uuid, uuid, date, time, time, integer, jsonb) is
  'Organizers: create/update a meeting window (local day and times in the event time zone) with its breaks ([{"start":"HH:mm","end":"HH:mm"}], null keeps them) and regenerate its slots. Returns the window id. Errors: NW003, NW004, NW005, NW008, 23514.';

revoke all on function networking.save_meeting_window(uuid, uuid, date, time, time, integer, jsonb) from public, anon;
grant execute on function networking.save_meeting_window(uuid, uuid, date, time, time, integer, jsonb)
  to authenticated, service_role;
