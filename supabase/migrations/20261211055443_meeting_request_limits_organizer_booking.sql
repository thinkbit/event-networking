-- NET-06-5 (stretch): request limits and organizer booking.
--
-- 1. networking.request_limits: one optional row per event with two limits per attendee. A null
--    limit (or no row) means "no limit".
--      max_requests_per_day  requests an attendee may SEND per calendar day (event time zone)
--      max_pending_requests  requests an attendee may have waiting for an answer at once
--    Attendees of the event may read it (the app tells them the limit); only owners and admins of
--    the organization write it; changes are written to audit_log.
-- 2. A BEFORE INSERT trigger on meeting_requests enforces both limits for EVERY insert path
--    (request_meeting() and a direct insert through the API). Errors: NW016 daily limit reached,
--    NW017 pending limit reached. Proposals for a new time (reschedules_meeting_id) are part of an
--    existing meeting, so they are not limited and do not count. A pending request whose slot has
--    ended no longer counts as pending.
-- 3. meetings.booked_by_organizer marks meetings an organizer arranged. Attendees cannot change it.
-- 4. networking.organizer_book_meeting(attendee_a, attendee_b, slot): an organizer books a meeting
--    for two attendees. Same double-booking and location rules as accept_meeting_request().
--    Group rules are deliberately NOT applied (the organizer decides who should meet); blocks are.

-- ---------------------------------------------------------------------------------------------
-- 1. Limits
-- ---------------------------------------------------------------------------------------------
create table networking.request_limits (
  event_id uuid primary key references networking.events (id) on delete cascade,
  max_requests_per_day smallint check (max_requests_per_day between 1 and 100),
  max_pending_requests smallint check (max_pending_requests between 1 and 100),
  updated_at timestamptz not null default now(),
  updated_by uuid references networking.profiles (id) on delete set null
);

comment on table networking.request_limits is
  'NET-06-5: per-attendee limits on meeting requests for one event (null or no row = no limit). Read by the event''s attendees and organizers; written by owners and admins.';
comment on column networking.request_limits.max_requests_per_day is
  'Requests one attendee may send per calendar day in the event time zone (1-100, null = no limit). Cancelled and declined requests still count.';
comment on column networking.request_limits.max_pending_requests is
  'Requests one attendee may have waiting for an answer at once (1-100, null = no limit). Requests for a slot that has ended do not count.';

alter table networking.request_limits enable row level security;

create policy "request_limits_select" on networking.request_limits for select to authenticated
  using (networking.can_manage_event(event_id) or networking.is_event_attendee(event_id) or (select networking.is_admin()));
create policy "request_limits_insert" on networking.request_limits for insert to authenticated
  with check (networking.has_org_role((select e.org_id from networking.events e where e.id = event_id), array['owner', 'admin']));
create policy "request_limits_update" on networking.request_limits for update to authenticated
  using (networking.has_org_role((select e.org_id from networking.events e where e.id = event_id), array['owner', 'admin']))
  with check (networking.has_org_role((select e.org_id from networking.events e where e.id = event_id), array['owner', 'admin']));
create policy "request_limits_delete" on networking.request_limits for delete to authenticated
  using (networking.has_org_role((select e.org_id from networking.events e where e.id = event_id), array['owner', 'admin']));

-- updated_at / updated_by come from the server, never from the client.
create or replace function networking.request_limits_stamp()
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

create trigger request_limits_stamp
  before insert or update on networking.request_limits
  for each row execute function networking.request_limits_stamp();

-- Every change is audited. Deleting an event cascades to its limits; the event is already gone
-- then, so there is nothing to write the audit row for.
create or replace function networking.request_limits_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event uuid := coalesce(new.event_id, old.event_id);
  v_org uuid;
begin
  select e.org_id into v_org from networking.events e where e.id = v_event;
  if v_org is null then
    return null;
  end if;

  if tg_op = 'UPDATE'
     and (new.max_requests_per_day, new.max_pending_requests) is not distinct from (old.max_requests_per_day, old.max_pending_requests) then
    return null;
  end if;

  insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, before, after)
  values (
    v_org, v_event, (select auth.uid()), 'request_limits.updated', 'request_limits',
    case when tg_op = 'INSERT' then null
         else pg_catalog.jsonb_build_object('max_requests_per_day', old.max_requests_per_day, 'max_pending_requests', old.max_pending_requests) end,
    case when tg_op = 'DELETE' then null
         else pg_catalog.jsonb_build_object('max_requests_per_day', new.max_requests_per_day, 'max_pending_requests', new.max_pending_requests) end
  );
  return null;
end;
$$;

revoke all on function networking.request_limits_audit() from public, anon, authenticated;

create trigger request_limits_audit
  after insert or update or delete on networking.request_limits
  for each row execute function networking.request_limits_audit();

-- ---------------------------------------------------------------------------------------------
-- 2. Enforcement on every insert into meeting_requests
-- ---------------------------------------------------------------------------------------------
create or replace function networking.meeting_requests_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limits networking.request_limits%rowtype;
  v_zone text;
  v_today date;
  v_count integer;
begin
  -- Proposing a new time belongs to an existing meeting: not limited, not counted.
  if new.reschedules_meeting_id is not null then
    return new;
  end if;

  select * into v_limits from networking.request_limits l where l.event_id = new.event_id;
  if not found or (v_limits.max_requests_per_day is null and v_limits.max_pending_requests is null) then
    return new;
  end if;

  -- One sender at a time, so two parallel requests cannot both pass the count (released at commit).
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('networking.reqlimit:' || new.from_attendee_id::text, 0)
  );

  if v_limits.max_requests_per_day is not null then
    select e.time_zone into v_zone from networking.events e where e.id = new.event_id;
    v_today := (pg_catalog.now() at time zone v_zone)::date;

    select pg_catalog.count(*) into v_count
    from networking.meeting_requests r
    where r.from_attendee_id = new.from_attendee_id
      and r.reschedules_meeting_id is null
      and (r.created_at at time zone v_zone)::date = v_today;

    if v_count >= v_limits.max_requests_per_day then
      raise exception 'daily request limit reached (% per day)', v_limits.max_requests_per_day
        using errcode = 'NW016';
    end if;
  end if;

  if v_limits.max_pending_requests is not null then
    select pg_catalog.count(*) into v_count
    from networking.meeting_requests r
    join networking.slots s on s.id = r.slot_id
    where r.from_attendee_id = new.from_attendee_id
      and r.reschedules_meeting_id is null
      and r.status = 'pending'
      and s.ends_at > pg_catalog.now();

    if v_count >= v_limits.max_pending_requests then
      raise exception 'pending request limit reached (% at once)', v_limits.max_pending_requests
        using errcode = 'NW017';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function networking.meeting_requests_limits() from public, anon, authenticated;

comment on function networking.meeting_requests_limits() is
  'NET-06-5: enforces request_limits on every new meeting request. NW016 daily limit reached, NW017 pending limit reached. Proposals for a new time are exempt.';

create trigger meeting_requests_limits
  before insert on networking.meeting_requests
  for each row execute function networking.meeting_requests_limits();

-- ---------------------------------------------------------------------------------------------
-- 3. Organizer-booked meetings
-- ---------------------------------------------------------------------------------------------
alter table networking.meetings
  add column booked_by_organizer boolean not null default false;

comment on column networking.meetings.booked_by_organizer is
  'NET-06-5: true when an organizer booked the meeting for both attendees (organizer_book_meeting). request_id is null then.';

-- Same guard as before; attendees now also cannot change booked_by_organizer.
create or replace function networking.meetings_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();

  if (new.event_id, new.attendee_a, new.attendee_b) is distinct from (old.event_id, old.attendee_a, old.attendee_b) then
    raise exception 'meeting attendees cannot change; cancel and book a new meeting' using errcode = '42501';
  end if;

  if current_user not in ('anon', 'authenticated') or networking.can_manage_event(old.event_id) then
    return new;
  end if;

  if (new.request_id, new.slot_id, new.location_id, new.created_by, new.created_at, new.booked_by_organizer)
     is distinct from
     (old.request_id, old.slot_id, old.location_id, old.created_by, old.created_at, old.booked_by_organizer) then
    raise exception 'only organizers can move a meeting' using errcode = '42501';
  end if;

  if new.status is distinct from old.status
     and not (old.status = 'scheduled' and new.status = 'cancelled') then
    raise exception 'attendees can only cancel a scheduled meeting' using errcode = 'NW004';
  end if;

  return new;
end;
$$;

create or replace function networking.organizer_book_meeting(
  p_attendee_a uuid,
  p_attendee_b uuid,
  p_slot uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_slot networking.slots%rowtype;
  v_event networking.events%rowtype;
  v_a networking.attendees%rowtype;
  v_b networking.attendees%rowtype;
  v_location uuid;
  v_location_name text;
  v_meeting uuid;
  v_constraint text;
  v_attempt integer := 0;
begin
  if v_uid is null then
    raise exception 'sign in to book a meeting' using errcode = 'NW003';
  end if;

  -- An unknown slot and a slot of an event the caller does not manage answer the same way.
  select * into v_slot from networking.slots s where s.id = p_slot;
  if not found or not networking.can_manage_event(v_slot.event_id) then
    raise exception 'you cannot book meetings for this event' using errcode = 'NW003';
  end if;

  if p_attendee_a is null or p_attendee_b is null or p_attendee_a = p_attendee_b then
    raise exception 'choose two different attendees' using errcode = 'NW003';
  end if;

  select * into v_a from networking.attendees a where a.id = p_attendee_a;
  select * into v_b from networking.attendees a where a.id = p_attendee_b;
  if v_a.id is null or v_b.id is null
     or v_a.event_id <> v_slot.event_id or v_b.event_id <> v_slot.event_id
     or v_a.status <> 'joined' or v_b.status <> 'joined' then
    raise exception 'both attendees must have joined this event' using errcode = 'NW003';
  end if;

  select * into v_event from networking.events e where e.id = v_slot.event_id;
  if v_event.status <> 'open' then
    raise exception 'event is not open' using errcode = 'NW006';
  end if;

  if networking._is_blocked_between(v_a.id, v_b.id) then
    raise exception 'this meeting is not allowed' using errcode = 'NW003';
  end if;

  -- Same per-slot lock as accept_meeting_request(): bookings and accepts in one slot run one at a time.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('networking.slot:' || v_slot.id::text, 0));

  if exists (
       select 1 from networking.meeting_participants p
       where p.slot_id = v_slot.id and p.status = 'scheduled'
         and p.attendee_id in (v_a.id, v_b.id)
     )
     or exists (
       select 1 from networking.availability_blocks b
       where b.slot_id = v_slot.id and b.attendee_id in (v_a.id, v_b.id)
     ) then
    raise exception 'one of them is already busy in this slot' using errcode = 'NW001';
  end if;

  loop
    v_attempt := v_attempt + 1;

    -- Same location rule as accept: active, not reserved or reserved for one of the two groups,
    -- free in this slot; reserved locations that match a group first, then sort_order, then name.
    select l.id into v_location
    from networking.locations l
    where l.event_id = v_event.id
      and l.active
      and (l.reserved_group_id is null or l.reserved_group_id in (v_a.group_id, v_b.group_id))
      and not exists (
        select 1 from networking.meetings m
        where m.slot_id = v_slot.id and m.location_id = l.id and m.status = 'scheduled'
      )
    order by (l.reserved_group_id is null), l.sort_order, l.name, l.id
    limit 1
    for update of l skip locked;

    if v_location is null then
      raise exception 'no free location in this slot' using errcode = 'NW002';
    end if;

    begin
      insert into networking.meetings (event_id, request_id, slot_id, location_id, attendee_a, attendee_b, status, created_by, booked_by_organizer)
      values (v_event.id, null, v_slot.id, v_location, v_a.id, v_b.id, 'scheduled', v_uid, true)
      returning id into v_meeting;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'meeting_participants_attendee_slot_key' then
        raise exception 'one of them is already busy in this slot' using errcode = 'NW001';
      elsif v_constraint = 'meetings_location_slot_key' and v_attempt < 5 then
        v_location := null;
        continue;
      elsif v_constraint = 'meetings_location_slot_key' then
        raise exception 'no free location in this slot' using errcode = 'NW002';
      end if;
      raise;
    end;
  end loop;

  -- Pending requests of either attendee in this slot can no longer be accepted.
  update networking.meeting_requests r
  set status = 'expired'
  where r.slot_id = v_slot.id
    and r.status = 'pending'
    and (r.from_attendee_id in (v_a.id, v_b.id) or r.to_attendee_id in (v_a.id, v_b.id));

  select l.name into v_location_name from networking.locations l where l.id = v_location;

  -- Both attendees are told about the booking.
  insert into networking.outbox (org_id, event_id, to_email, template, payload)
  select v_event.org_id, v_event.id, x.email, 'meeting.booked',
         pg_catalog.jsonb_build_object(
           'meeting_id', v_meeting, 'with_attendee_id', x.other_id,
           'slot_id', v_slot.id, 'starts_at', v_slot.starts_at, 'ends_at', v_slot.ends_at,
           'location_id', v_location, 'location_name', v_location_name
         )
  from (values (v_a.email, v_b.id), (v_b.email, v_a.id)) as x (email, other_id);

  insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, target_id, after)
  values (
    v_event.org_id, v_event.id, v_uid, 'meeting.booked_by_organizer', 'meetings', v_meeting,
    pg_catalog.jsonb_build_object(
      'attendee_a', v_a.id, 'attendee_b', v_b.id, 'slot_id', v_slot.id, 'location_id', v_location
    )
  );

  return v_meeting;
end;
$$;

comment on function networking.organizer_book_meeting(uuid, uuid, uuid) is
  'An organizer (any staff role) books a scheduled meeting for two joined attendees in a slot, at a free location chosen like accept_meeting_request() does. Group rules do not apply; blocks do. Pending requests of either attendee in that slot expire. Queues a meeting.booked outbox row for both and writes audit_log meeting.booked_by_organizer. Returns the meeting id. Errors: NW001 one of them is busy, NW002 no free location, NW003 not allowed (not an organizer of the slot''s event, same person twice, not joined, blocked), NW006 event not open.';

revoke all on function networking.organizer_book_meeting(uuid, uuid, uuid) from public, anon;
grant execute on function networking.organizer_book_meeting(uuid, uuid, uuid) to authenticated, service_role;
