-- NET-06-2 Meeting requests: Complete.
--
--  1. meeting_requests.reschedules_meeting_id: a "propose a new time" request points at the meeting
--     it would move (deleting the meeting deletes the proposal). Set only by propose_new_time(); clients cannot insert or edit it.
--  2. cancel_meeting(meeting): either attendee cancels a scheduled meeting. The slot and the
--     location are free again (the double-booking indexes only cover scheduled meetings), pending
--     proposals for that meeting are cancelled, the other attendee gets a `meeting.cancelled`
--     outbox row and an audit row is written.
--  3. propose_new_time(meeting, slot, message): either attendee asks the other for a new slot. It
--     creates a pending request linked to the meeting; a newer proposal from the same person
--     replaces their older pending one.
--  4. cancel_meeting_request(request): the sender withdraws a pending request.
--  5. accept_meeting_request(): a normal request creates a meeting as before; a request that
--     reschedules a meeting MOVES that meeting to the new slot with a free location (the current
--     table is kept when it is free). Either way it queues a `meeting.reminder` outbox row for
--     BOTH attendees. Nothing is ever sent: the outbox is a simulated queue.
--
-- Lock order everywhere: slot advisory lock, then the meeting row, then request rows, so cancel,
-- propose and accept cannot deadlock each other.
-- No new tables, so no new RLS policy; the insert policy and the update guard are tightened for the
-- new column. The new functions are SECURITY DEFINER, check the caller first and are executable by
-- signed-in users only.

-- 1. Link column -------------------------------------------------------------------------------
alter table networking.meeting_requests add column reschedules_meeting_id uuid;
alter table networking.meeting_requests
  add constraint meeting_requests_reschedule_fk foreign key (event_id, reschedules_meeting_id)
  references networking.meetings (event_id, id) on delete cascade;
create index meeting_requests_reschedules_idx on networking.meeting_requests (reschedules_meeting_id)
  where reschedules_meeting_id is not null;

comment on column networking.meeting_requests.reschedules_meeting_id is
  'Set when the request proposes a new time for that meeting; accepting it moves the meeting. Written only by propose_new_time().';

-- Clients cannot forge the link when they insert a request ...
drop policy "meeting_requests_insert_sender" on networking.meeting_requests;
create policy "meeting_requests_insert_sender"
  on networking.meeting_requests for insert
  to authenticated
  with check (
    status = 'pending'
    and responded_at is null
    and reschedules_meeting_id is null
    and networking.is_my_attendee(from_attendee_id)
    and networking.can_request_meeting(from_attendee_id, to_attendee_id)
  );

-- ... or edit it afterwards (same guard as before, with the new column in the immutable list).
create or replace function networking.meeting_requests_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.responded_at := case when new.status = 'pending' then null else now() end;
  end if;

  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if (new.id, new.event_id, new.from_attendee_id, new.to_attendee_id, new.slot_id, new.message, new.created_at, new.reschedules_meeting_id)
     is distinct from
     (old.id, old.event_id, old.from_attendee_id, old.to_attendee_id, old.slot_id, old.message, old.created_at, old.reschedules_meeting_id) then
    raise exception 'meeting requests cannot be edited; cancel and send a new one' using errcode = '42501';
  end if;

  if new.status is not distinct from old.status then
    return new;
  end if;

  if old.status <> 'pending' then
    raise exception 'request is no longer pending' using errcode = 'NW004';
  end if;

  if new.status = 'accepted' then
    raise exception 'use accept_meeting_request() to accept' using errcode = 'NW004';
  end if;

  if networking.can_manage_event(old.event_id) and new.status in ('declined', 'cancelled', 'expired') then
    return new;
  end if;

  if new.status = 'declined' and networking.is_my_attendee(old.to_attendee_id) then
    return new;
  end if;

  if new.status = 'cancelled' and networking.is_my_attendee(old.from_attendee_id) then
    return new;
  end if;

  raise exception 'not allowed to set this request to %', new.status using errcode = 'NW003';
end;
$$;

-- 2. Cancel a meeting --------------------------------------------------------------------------
--   NW003 not one of the two attendees   NW004 not scheduled any more   NW005 unknown meeting
create or replace function networking.cancel_meeting(p_meeting uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m networking.meetings%rowtype;
  v_me networking.attendees%rowtype;
  v_other networking.attendees%rowtype;
  v_org uuid;
begin
  select * into v_m from networking.meetings m where m.id = p_meeting for update;
  if not found then
    raise exception 'meeting not found' using errcode = 'NW005';
  end if;

  select * into v_me from networking.attendees a
  where a.id in (v_m.attendee_a, v_m.attendee_b) and a.user_id = v_uid and a.status = 'joined';
  if v_uid is null or v_me.id is null then
    raise exception 'only the two attendees can cancel this meeting' using errcode = 'NW003';
  end if;

  if v_m.status <> 'scheduled' then
    raise exception 'meeting is no longer scheduled (%)', v_m.status using errcode = 'NW004';
  end if;

  select * into v_other from networking.attendees a
  where a.id = case when v_me.id = v_m.attendee_a then v_m.attendee_b else v_m.attendee_a end;

  -- Frees the slot and the location (the unique indexes cover scheduled meetings only).
  update networking.meetings m set status = 'cancelled' where m.id = v_m.id;

  -- A proposal to move a cancelled meeting is moot.
  update networking.meeting_requests r
  set status = 'cancelled'
  where r.reschedules_meeting_id = v_m.id and r.status = 'pending';

  select e.org_id into v_org from networking.events e where e.id = v_m.event_id;

  insert into networking.outbox (org_id, event_id, to_email, template, payload)
  values (
    v_org, v_m.event_id, v_other.email, 'meeting.cancelled',
    jsonb_build_object('meeting_id', v_m.id, 'slot_id', v_m.slot_id, 'location_id', v_m.location_id,
                       'cancelled_by_attendee_id', v_me.id)
  );

  insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, target_id, after)
  values (
    v_org, v_m.event_id, v_uid, 'meeting.cancelled', 'meetings', v_m.id,
    jsonb_build_object('slot_id', v_m.slot_id, 'location_id', v_m.location_id)
  );
end;
$$;

comment on function networking.cancel_meeting(uuid) is
  'Either attendee cancels a scheduled meeting; slot and location become free, the other attendee is queued a meeting.cancelled outbox row. Errors: NW003 not an attendee of it, NW004 not scheduled, NW005 not found.';

-- 3. Propose a new time ------------------------------------------------------------------------
--   NW003 not an attendee of the meeting / slot of another event / blocked, group rule, hidden
--   NW004 meeting not scheduled   NW005 unknown meeting or slot   NW006 event not open
--   22023 same slot as now, or message over 300 characters   23505 already requested for that slot
create or replace function networking.propose_new_time(p_meeting uuid, p_slot uuid, p_message text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m networking.meetings%rowtype;
  v_slot networking.slots%rowtype;
  v_me uuid;
  v_other uuid;
  v_status text;
  v_message text := nullif(pg_catalog.btrim(p_message), '');
  v_id uuid;
begin
  select * into v_m from networking.meetings m where m.id = p_meeting for update;
  if not found then
    raise exception 'meeting not found' using errcode = 'NW005';
  end if;

  select a.id into v_me from networking.attendees a
  where a.id in (v_m.attendee_a, v_m.attendee_b) and a.user_id = v_uid and a.status = 'joined';
  if v_uid is null or v_me is null then
    raise exception 'only the two attendees can propose a new time' using errcode = 'NW003';
  end if;
  v_other := case when v_me = v_m.attendee_a then v_m.attendee_b else v_m.attendee_a end;

  if v_m.status <> 'scheduled' then
    raise exception 'meeting is no longer scheduled (%)', v_m.status using errcode = 'NW004';
  end if;

  select * into v_slot from networking.slots s where s.id = p_slot;
  if not found then
    raise exception 'slot not found' using errcode = 'NW005';
  end if;
  if v_slot.event_id <> v_m.event_id then
    raise exception 'slot belongs to another event' using errcode = 'NW003';
  end if;
  if v_slot.id = v_m.slot_id then
    raise exception 'pick a different time than the current one' using errcode = '22023';
  end if;

  select e.status into v_status from networking.events e where e.id = v_m.event_id;
  if v_status is distinct from 'open' then
    raise exception 'event is not open' using errcode = 'NW006';
  end if;

  if not networking.can_request_meeting(v_me, v_other) then
    raise exception 'you cannot request a meeting with this person' using errcode = 'NW003';
  end if;

  if pg_catalog.char_length(v_message) > 300 then
    raise exception 'the message can be at most 300 characters' using errcode = '22023';
  end if;

  -- A newer proposal replaces the proposer's older pending one for this meeting.
  update networking.meeting_requests r
  set status = 'cancelled'
  where r.reschedules_meeting_id = v_m.id and r.from_attendee_id = v_me and r.status = 'pending';

  insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id, message, reschedules_meeting_id)
  values (v_m.event_id, v_me, v_other, v_slot.id, v_message, v_m.id)
  returning id into v_id;

  return v_id;
end;
$$;

comment on function networking.propose_new_time(uuid, uuid, text) is
  'Either attendee of a scheduled meeting asks the other for a new slot: creates a pending request linked to the meeting (reschedules_meeting_id). Accepting it moves the meeting. Returns the request id. Errors: NW003, NW004, NW005, NW006, 22023, 23505.';

-- 4. Withdraw a request ------------------------------------------------------------------------
create or replace function networking.cancel_meeting_request(p_request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_req networking.meeting_requests%rowtype;
  v_from networking.attendees%rowtype;
begin
  select * into v_req from networking.meeting_requests r where r.id = p_request;
  if not found then
    raise exception 'meeting request not found' using errcode = 'NW005';
  end if;

  select * into v_from from networking.attendees a where a.id = v_req.from_attendee_id;
  if v_uid is null or v_from.user_id is distinct from v_uid or v_from.status <> 'joined' then
    raise exception 'only the sender can cancel this request' using errcode = 'NW003';
  end if;

  select * into v_req from networking.meeting_requests r where r.id = p_request for update;
  if v_req.status <> 'pending' then
    raise exception 'request is no longer pending (%)', v_req.status using errcode = 'NW004';
  end if;

  update networking.meeting_requests r set status = 'cancelled' where r.id = v_req.id;
end;
$$;

comment on function networking.cancel_meeting_request(uuid) is
  'The sender withdraws a pending request. Errors: NW003 not the sender, NW004 already answered, NW005 not found.';

-- 5. Accept: new meeting or move, reminders for both ----------------------------------------------
create or replace function networking.accept_meeting_request(request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_req networking.meeting_requests%rowtype;
  v_from networking.attendees%rowtype;
  v_to networking.attendees%rowtype;
  v_event networking.events%rowtype;
  v_slot networking.slots%rowtype;
  v_old networking.meetings%rowtype;
  v_move boolean;
  v_location uuid;
  v_location_name text;
  v_meeting uuid;
  v_constraint text;
  v_attempt integer := 0;
begin
  -- Cheap checks first, without locks, so strangers cannot queue on a slot.
  select * into v_req from networking.meeting_requests r where r.id = request_id;
  if not found then
    raise exception 'meeting request not found' using errcode = 'NW005';
  end if;

  select * into v_to from networking.attendees a where a.id = v_req.to_attendee_id;
  if v_uid is null or v_to.user_id is distinct from v_uid or v_to.status <> 'joined' then
    raise exception 'only the recipient can accept this request' using errcode = 'NW003';
  end if;

  -- One accept at a time per slot (released at commit/rollback). Taken before any row lock.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('networking.slot:' || v_req.slot_id::text, 0));

  -- A request that proposes a new time locks its meeting first, then itself (same order as
  -- cancel_meeting and propose_new_time).
  v_move := v_req.reschedules_meeting_id is not null;
  if v_move then
    select * into v_old from networking.meetings m where m.id = v_req.reschedules_meeting_id for update;
  end if;

  select * into v_req from networking.meeting_requests r where r.id = request_id for update;
  if v_req.status <> 'pending' then
    raise exception 'request is no longer pending (%)', v_req.status using errcode = 'NW004';
  end if;

  select * into v_to from networking.attendees a where a.id = v_req.to_attendee_id;
  if v_to.status <> 'joined' then
    raise exception 'only the recipient can accept this request' using errcode = 'NW003';
  end if;

  select * into v_event from networking.events e where e.id = v_req.event_id;
  if v_event.status <> 'open' then
    raise exception 'event is not open' using errcode = 'NW006';
  end if;

  select * into v_from from networking.attendees a where a.id = v_req.from_attendee_id;
  if v_from.status <> 'joined'
     or networking._is_blocked_between(v_from.id, v_to.id)
     or not networking._group_pair_allowed(v_event.id, v_from.group_id, v_to.group_id) then
    raise exception 'this meeting is not allowed' using errcode = 'NW003';
  end if;

  if v_move then
    -- The meeting must still exist, belong to exactly these two people and still be scheduled.
    if v_old.id is null or v_old.status <> 'scheduled' or v_old.slot_id = v_req.slot_id then
      raise exception 'the meeting can no longer be moved' using errcode = 'NW004';
    end if;
    if not (array[v_old.attendee_a, v_old.attendee_b] @> array[v_from.id, v_to.id]) then
      raise exception 'this request does not belong to that meeting' using errcode = 'NW003';
    end if;
  end if;

  if exists (
       select 1 from networking.meeting_participants p
       where p.slot_id = v_req.slot_id and p.status = 'scheduled'
         and p.attendee_id in (v_from.id, v_to.id)
     )
     or exists (
       select 1 from networking.availability_blocks b
       where b.slot_id = v_req.slot_id and b.attendee_id in (v_from.id, v_to.id)
     ) then
    raise exception 'one of you is already busy in this slot' using errcode = 'NW001';
  end if;

  loop
    v_attempt := v_attempt + 1;

    -- Eligible: active, not reserved or reserved for one of the two groups, free in this slot.
    -- A moved meeting keeps its table when that is free; otherwise reserved locations matching a
    -- group come first, then sort_order, then name.
    select l.id into v_location
    from networking.locations l
    where l.event_id = v_event.id
      and l.active
      and (l.reserved_group_id is null or l.reserved_group_id in (v_from.group_id, v_to.group_id))
      and not exists (
        select 1 from networking.meetings m
        where m.slot_id = v_req.slot_id and m.location_id = l.id and m.status = 'scheduled'
      )
    order by (v_move and l.id is distinct from v_old.location_id), (l.reserved_group_id is null), l.sort_order, l.name, l.id
    limit 1
    for update of l skip locked;

    if v_location is null then
      raise exception 'no free location in this slot' using errcode = 'NW002';
    end if;

    begin
      if v_move then
        update networking.meetings m
        set slot_id = v_req.slot_id, location_id = v_location
        where m.id = v_old.id;
        v_meeting := v_old.id;
      else
        insert into networking.meetings (event_id, request_id, slot_id, location_id, attendee_a, attendee_b, status, created_by)
        values (v_event.id, v_req.id, v_req.slot_id, v_location, v_from.id, v_to.id, 'scheduled', v_uid)
        returning id into v_meeting;
      end if;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'meeting_participants_attendee_slot_key' then
        raise exception 'one of you is already busy in this slot' using errcode = 'NW001';
      elsif v_constraint = 'meetings_location_slot_key' and v_attempt < 5 then
        v_location := null;
        continue;
      elsif v_constraint = 'meetings_location_slot_key' then
        raise exception 'no free location in this slot' using errcode = 'NW002';
      end if;
      raise;
    end;
  end loop;

  update networking.meeting_requests r
  set status = 'accepted'
  where r.id = v_req.id;

  -- Other pending requests involving either attendee in this slot can no longer be accepted.
  update networking.meeting_requests r
  set status = 'expired'
  where r.slot_id = v_req.slot_id
    and r.status = 'pending'
    and r.id <> v_req.id
    and (r.from_attendee_id in (v_from.id, v_to.id) or r.to_attendee_id in (v_from.id, v_to.id));

  -- Other proposals to move the same meeting are moot now.
  if v_move then
    update networking.meeting_requests r
    set status = 'cancelled'
    where r.reschedules_meeting_id = v_old.id and r.status = 'pending' and r.id <> v_req.id;
  end if;

  select * into v_slot from networking.slots s where s.id = v_req.slot_id;
  select l.name into v_location_name from networking.locations l where l.id = v_location;

  -- The proposer hears the answer; BOTH attendees get a reminder with the time and table.
  insert into networking.outbox (org_id, event_id, to_email, template, payload)
  values (
    v_event.org_id, v_event.id, v_from.email,
    case when v_move then 'meeting.rescheduled' else 'meeting.accepted' end,
    jsonb_build_object('meeting_id', v_meeting, 'request_id', v_req.id, 'with_attendee_id', v_to.id)
  );

  insert into networking.outbox (org_id, event_id, to_email, template, payload)
  select v_event.org_id, v_event.id, x.email, 'meeting.reminder',
         pg_catalog.jsonb_build_object(
           'meeting_id', v_meeting, 'request_id', v_req.id, 'with_attendee_id', x.other_id,
           'slot_id', v_slot.id, 'starts_at', v_slot.starts_at, 'ends_at', v_slot.ends_at,
           'location_id', v_location, 'location_name', v_location_name, 'rescheduled', v_move
         )
  from (values (v_from.email, v_to.id), (v_to.email, v_from.id)) as x (email, other_id);

  insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, target_id, after)
  values (
    v_event.org_id, v_event.id, v_uid,
    case when v_move then 'meeting.rescheduled' else 'meeting.accepted' end, 'meetings', v_meeting,
    jsonb_build_object('request_id', v_req.id, 'slot_id', v_req.slot_id, 'location_id', v_location)
  );

  return v_meeting;
end;
$$;

comment on function networking.accept_meeting_request(uuid) is
  'Recipient accepts a pending request: creates a scheduled meeting at a free location, or moves the meeting the request proposes a new time for. Queues a meeting.reminder outbox row for both attendees. Accepts in one slot run one at a time. Returns the meeting id. Errors: NW001 slot taken, NW002 no free location, NW003 not allowed, NW004 not pending / meeting gone, NW005 not found, NW006 event not open.';

-- Grants ----------------------------------------------------------------------------------------
revoke all on function networking.cancel_meeting(uuid) from public, anon;
revoke all on function networking.propose_new_time(uuid, uuid, text) from public, anon;
revoke all on function networking.cancel_meeting_request(uuid) from public, anon;
grant execute on function networking.cancel_meeting(uuid) to authenticated, service_role;
grant execute on function networking.propose_new_time(uuid, uuid, text) to authenticated, service_role;
grant execute on function networking.cancel_meeting_request(uuid) to authenticated, service_role;
