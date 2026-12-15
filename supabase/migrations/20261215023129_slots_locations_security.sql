-- NET-05-3 Slots & locations (Test): security fixes found while testing the module.
--
--  1. Slot generation is capped. A crafted request could insert one meeting window spanning months
--     (only the start day was checked) and call generate_slots(): a 30-day window of 10-minute slots
--     made 4,320 rows, a year about 52,000. Now:
--       * constraint meeting_windows_max_slots: a window holds at most 500 slots (23514);
--       * constraint meeting_windows_breaks_max: at most 20 breaks per window (23514), since
--         generate_slots() scans every break for every slot;
--       * generate_slots() refuses a window above either limit (23514) before it writes anything,
--         which also covers rows saved before the constraints existed (NOT VALID: old rows are not
--         re-checked, so this migration can never fail on existing data).
--     Windows saved from the app are within one day (at most 143 slots of 10 minutes).
--  2. Slots come only from generate_slots(). Organizers could insert or move slots directly through
--     the API (policies slots_insert / slots_update), which skipped the cap above and the window's
--     bounds. Both are now explicit deny policies (slots_insert_none / slots_update_none);
--     generate_slots() and duplicate_event() run as the table owner and are not affected. Deleting
--     a free slot stays allowed (slots_delete); a booked slot is protected by its foreign keys.
--  3. availability_blocks_guard() runs before RLS and answered NW020 ("has a meeting") for ANY attendee
--     id, so a forged insert told another user whether someone had a meeting in a slot (and so,
--     with attendee_busy_slots(), a meeting apart from a block), even for people they cannot see or
--     in another event. New trigger availability_blocks_caller_check fires first and refuses a row
--     that is not the caller's own with the same 42501 as RLS.
--  4. meeting_requests_slot_not_blocked() had the same leak: a request forged as another sender, or
--     to someone the sender may not request, answered NW001 exactly when the recipient had blocked
--     the slot. New trigger meeting_requests_sender_check fires just before it and refuses a request
--     that fails the RLS insert rule (is_my_attendee(sender) and can_request_meeting) with 42501.
--     request_meeting() and propose_new_time() check the same rule themselves and insert as the
--     table owner, so they are not affected.

-- ---------------------------------------------------------------------------------------------
-- 1. Caps on meeting windows and slot generation
-- ---------------------------------------------------------------------------------------------
alter table networking.meeting_windows
  add constraint meeting_windows_max_slots
    check (end_at - start_at <= make_interval(mins => 500 * slot_minutes)) not valid,
  add constraint meeting_windows_breaks_max
    check (case when jsonb_typeof(breaks) = 'array' then jsonb_array_length(breaks) <= 20 else true end) not valid;

comment on constraint meeting_windows_max_slots on networking.meeting_windows is
  'NET-05-3: a window holds at most 500 slots (MAX_SLOTS_PER_WINDOW in src/lib/domain/slots.ts).';
comment on constraint meeting_windows_breaks_max on networking.meeting_windows is
  'NET-05-3: at most 20 breaks per window (MAX_BREAKS_PER_WINDOW in src/lib/domain/slots.ts).';

-- Same as the data foundation's generate_slots() plus the two caps (checked after the caller).
create or replace function networking.generate_slots(window_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window networking.meeting_windows%rowtype;
  v_len interval;
  v_cursor timestamptz;
  v_end timestamptz;
  v_break_end timestamptz;
  v_starts timestamptz[] := '{}';
  v_ends timestamptz[] := '{}';
  v_count integer;
begin
  select * into v_window from networking.meeting_windows w where w.id = window_id;
  if not found then
    raise exception 'meeting window not found' using errcode = 'NW005';
  end if;

  if (select auth.uid()) is not null and not networking.can_manage_event(v_window.event_id) then
    raise exception 'only organizers can generate slots' using errcode = 'NW003';
  end if;

  -- Caps (NET-05-3): refuse before building anything, so a crafted window cannot create millions of rows.
  if pg_catalog.floor(extract(epoch from (v_window.end_at - v_window.start_at)) / (v_window.slot_minutes * 60)) > 500 then
    raise exception 'a meeting window can hold at most 500 slots' using errcode = '23514';
  end if;
  if pg_catalog.jsonb_array_length(v_window.breaks) > 20 then
    raise exception 'a meeting window can have at most 20 breaks' using errcode = '23514';
  end if;

  v_len := make_interval(mins => v_window.slot_minutes);

  v_cursor := v_window.start_at;
  while v_cursor + v_len <= v_window.end_at loop
    v_end := v_cursor + v_len;
    select max((b ->> 'end_at')::timestamptz) into v_break_end
    from jsonb_array_elements(v_window.breaks) b
    where (b ->> 'start_at')::timestamptz < v_end
      and (b ->> 'end_at')::timestamptz > v_cursor;
    if v_break_end is not null then
      v_cursor := v_break_end;
    else
      v_starts := v_starts || v_cursor;
      v_ends := v_ends || v_end;
      v_cursor := v_end;
    end if;
  end loop;

  delete from networking.slots s
  where s.window_id = v_window.id
    and not exists (
      select 1 from unnest(v_starts, v_ends) as n (starts_at, ends_at)
      where n.starts_at = s.starts_at and n.ends_at = s.ends_at
    )
    and not exists (select 1 from networking.meeting_requests r where r.slot_id = s.id)
    and not exists (select 1 from networking.meetings m where m.slot_id = s.id);

  begin
    insert into networking.slots (event_id, window_id, starts_at, ends_at)
    select v_window.event_id, v_window.id, n.starts_at, n.ends_at
    from unnest(v_starts, v_ends) as n (starts_at, ends_at)
    where not exists (
      select 1 from networking.slots s
      where s.event_id = v_window.event_id and s.starts_at = n.starts_at and s.ends_at = n.ends_at
    );
  exception when exclusion_violation then
    raise exception 'new slots overlap existing slots (booked slots are never removed)' using errcode = 'NW008';
  end;

  select count(*) into v_count from networking.slots s where s.window_id = v_window.id;
  return v_count;
end;
$$;

comment on function networking.generate_slots(uuid) is
  'Organizers: (re)generate the slots of a meeting window. Keeps slots that have requests/meetings. At most 500 slots and 20 breaks per window. Errors: NW003, NW005, NW008, 23514.';

-- ---------------------------------------------------------------------------------------------
-- 2. Slots are written only by generate_slots()
-- ---------------------------------------------------------------------------------------------
drop policy "slots_insert" on networking.slots;
drop policy "slots_update" on networking.slots;

create policy "slots_insert_none" on networking.slots for insert to authenticated
  with check (false);
create policy "slots_update_none" on networking.slots for update to authenticated
  using (false) with check (false);

-- ---------------------------------------------------------------------------------------------
-- 3. Caller checks that fire before the NET-05-2 guards
-- ---------------------------------------------------------------------------------------------
-- BEFORE triggers run before RLS, and triggers of one table fire in name order. These two run as
-- the caller (SECURITY INVOKER) so `current_user` tells a direct API insert ('authenticated') from
-- an insert made inside a SECURITY DEFINER function or by an operator (the table owner); only the
-- first is checked, like meeting_requests_group_rule(). They answer with the same 42501 as RLS.

-- availability_blocks_caller_check fires before availability_blocks_guard ("c" < "g").
create or replace function networking.availability_blocks_caller_check()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and not networking.is_my_attendee(new.attendee_id) then
    raise exception 'new row violates row-level security policy for table "availability_blocks"'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function networking.availability_blocks_caller_check() from public, anon, authenticated;

comment on function networking.availability_blocks_caller_check() is
  'NET-05-3: refuses (42501, like RLS) a direct insert of an availability block that is not the caller''s own, before availability_blocks_guard() can answer NW020 about someone else''s meetings.';

create trigger availability_blocks_caller_check
  before insert on networking.availability_blocks
  for each row execute function networking.availability_blocks_caller_check();

-- meeting_requests_sender_check fires after meeting_requests_group_rule and meeting_requests_limits
-- (their answers are unchanged) and before meeting_requests_slot_not_blocked ("se" < "sl").
create or replace function networking.meeting_requests_sender_check()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated')
     and not (
       networking.is_my_attendee(new.from_attendee_id)
       and networking.can_request_meeting(new.from_attendee_id, new.to_attendee_id)
     ) then
    raise exception 'new row violates row-level security policy for table "meeting_requests"'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function networking.meeting_requests_sender_check() from public, anon, authenticated;

comment on function networking.meeting_requests_sender_check() is
  'NET-05-3: refuses (42501, like RLS) a direct insert of a meeting request the caller may not send, before meeting_requests_slot_not_blocked() can answer NW001 about the recipient''s blocked slots.';

create trigger meeting_requests_sender_check
  before insert on networking.meeting_requests
  for each row execute function networking.meeting_requests_sender_check();
