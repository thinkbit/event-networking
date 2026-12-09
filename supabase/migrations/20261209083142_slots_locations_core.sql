-- NET-05-1 Slots & locations (Core): rules for meeting windows and an atomic "save window" RPC.
--
--   * slot length is 10 to 60 minutes and must divide the window evenly ("the slot length fits")
--   * windows of one event never overlap: NW008 from a trigger (clear error), backed by an
--     exclusion constraint for concurrent inserts (23P01)
--   * a window whose slots already have meetings or meeting requests cannot be edited or deleted
--     (NW004); cancel or move those first
--   * save_meeting_window() creates or updates a window from local day + wall-clock times in the
--     event's time zone and regenerates its slots with generate_slots(), in one transaction
--
-- Locations need no schema change: networking.locations (RLS from the data foundation) already
-- holds one meeting per slot through the unique index meetings_location_slot_key.

-- ---------------------------------------------------------------------------------------------
-- Constraints
-- ---------------------------------------------------------------------------------------------
alter table networking.meeting_windows
  add constraint meeting_windows_slot_minutes_core check (slot_minutes between 10 and 60),
  add constraint meeting_windows_slot_fits check (
    mod(extract(epoch from (end_at - start_at))::bigint, slot_minutes::bigint * 60) = 0
  ),
  add constraint meeting_windows_no_overlap exclude using gist (
    event_id with =,
    tstzrange(start_at, end_at, '[)') with &&
  );

comment on constraint meeting_windows_slot_fits on networking.meeting_windows is
  'The window length is a whole number of slots (no unusable tail).';

-- ---------------------------------------------------------------------------------------------
-- Trigger: windows of one event never overlap (NW008)
-- ---------------------------------------------------------------------------------------------
create or replace function networking.meeting_windows_no_overlap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from networking.meeting_windows w
    where w.event_id = new.event_id
      and w.id <> new.id
      and w.start_at < new.end_at
      and new.start_at < w.end_at
  ) then
    raise exception 'meeting window overlaps another window of this event' using errcode = 'NW008';
  end if;
  return new;
end;
$$;

create trigger meeting_windows_no_overlap
  before insert or update of start_at, end_at, event_id on networking.meeting_windows
  for each row execute function networking.meeting_windows_no_overlap();

-- ---------------------------------------------------------------------------------------------
-- Trigger: a window with meetings or requests is locked (NW004)
-- ---------------------------------------------------------------------------------------------
create or replace function networking.meeting_windows_guard_bookings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
     and (new.event_id, new.day, new.start_at, new.end_at, new.slot_minutes, new.breaks)
         is not distinct from (old.event_id, old.day, old.start_at, old.end_at, old.slot_minutes, old.breaks) then
    return new;
  end if;

  -- Deleting the whole event cascades here after the event row is gone: allow it.
  if tg_op = 'DELETE' and not exists (select 1 from networking.events e where e.id = old.event_id) then
    return old;
  end if;

  if networking._window_has_bookings(old.id) then
    raise exception 'meeting window has meetings or meeting requests; cancel them before changing it'
      using errcode = 'NW004';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- True when any slot of the window is referenced by a meeting or a meeting request (any status).
-- Internal (takes an arbitrary window): not granted to clients.
create or replace function networking._window_has_bookings(window_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from networking.slots s
    join networking.meetings m on m.slot_id = s.id
    where s.window_id = _window_has_bookings.window_id
  ) or exists (
    select 1 from networking.slots s
    join networking.meeting_requests r on r.slot_id = s.id
    where s.window_id = _window_has_bookings.window_id
  );
$$;

create trigger meeting_windows_guard_bookings
  before update or delete on networking.meeting_windows
  for each row execute function networking.meeting_windows_guard_bookings();

-- ---------------------------------------------------------------------------------------------
-- RPC: save_meeting_window
-- ---------------------------------------------------------------------------------------------
-- Organizers: creates (p_window_id null) or updates a meeting window from the local day and
-- wall-clock times in the event's time zone, then regenerates its slots with generate_slots().
-- Returns the window id. Errors: NW003 not an organizer, NW005 event/window not found,
-- NW004 window has bookings, NW008 overlaps another window, 23514 invalid times/slot length.
create or replace function networking.save_meeting_window(
  p_event_id uuid,
  p_window_id uuid,
  p_day date,
  p_start_time time,
  p_end_time time,
  p_slot_minutes integer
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

  if p_window_id is null then
    insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes)
    values (p_event_id, p_day, v_start, v_end, p_slot_minutes)
    returning id into v_id;
  else
    update networking.meeting_windows w
    set day = p_day, start_at = v_start, end_at = v_end, slot_minutes = p_slot_minutes
    where w.id = p_window_id and w.event_id = p_event_id
    returning w.id into v_id;
    if v_id is null then
      raise exception 'meeting window not found' using errcode = 'NW005';
    end if;
  end if;

  perform networking.generate_slots(v_id);
  return v_id;
end;
$$;

comment on function networking.save_meeting_window(uuid, uuid, date, time, time, integer) is
  'Organizers: create/update a meeting window (local day and times in the event time zone) and regenerate its slots. Returns the window id. Errors: NW003, NW004, NW005, NW008, 23514.';

-- ---------------------------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------------------------
revoke all on function networking.save_meeting_window(uuid, uuid, date, time, time, integer) from public, anon;
grant execute on function networking.save_meeting_window(uuid, uuid, date, time, time, integer)
  to authenticated, service_role;

revoke all on function networking._window_has_bookings(uuid) from public, anon, authenticated;
revoke all on function networking.meeting_windows_no_overlap() from public, anon, authenticated;
revoke all on function networking.meeting_windows_guard_bookings() from public, anon, authenticated;
