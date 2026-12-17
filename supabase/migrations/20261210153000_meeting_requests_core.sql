-- NET-06-1 Meeting requests: Core.
--
--  1. Message limit: a request message is at most 300 characters (was 500 in the data foundation).
--  2. request_meeting(to, slot, message): the way attendees send a request. Raises NW003 for
--     group pairs without a rule, blocked pairs, hidden people and any cross-event combination,
--     NW006 when the event is not open, NW005 for an unknown slot. (Direct inserts still go through
--     the RLS policy meeting_requests_insert_sender and fail with 42501.)
--  3. decline_meeting_request(request): recipient only; NW004 when it was already answered.
--  4. accept_meeting_request(): same behavior as before, plus a per-slot advisory lock taken BEFORE
--     the request row is locked. Without it two recipients accepting different requests that share
--     an attendee in one slot could deadlock (each holds its own request row while expiring the
--     other's), and the loser got 40P01 instead of a clean answer. With it the second accept waits,
--     then sees the first one's result (NW004 request expired, NW001 attendee busy). The unique
--     indexes stay the final guarantee for writers that do not take the lock (organizer bookings).
--
-- Tables are unchanged, so no new RLS policy is needed; the new functions are SECURITY DEFINER,
-- check the caller first and are executable by signed-in users only.

-- 1. Message limit. NOT VALID keeps any older longer row readable; every new or changed row is checked.
alter table networking.meeting_requests drop constraint meeting_requests_message_length;
alter table networking.meeting_requests
  add constraint meeting_requests_message_length
  check (message is null or char_length(message) <= 300) not valid;

-- 2. Send a request ---------------------------------------------------------------------------
-- The sender is always the caller's own joined attendee row in the slot's event.
--   NW003 not signed in / not a joined attendee of the slot's event / recipient in another event /
--         recipient unknown / group rule, block or visibility forbids it
--   NW005 slot not found       NW006 event not open
--   22023 message longer than 300 characters
--   23505 the same pending request already exists (one pending request per pair and slot)
-- A busy slot is not rejected here: accept_meeting_request() is the authority (NW001); the app only
-- offers free slots.
create or replace function networking.request_meeting(
  p_to_attendee uuid,
  p_slot uuid,
  p_message text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_slot networking.slots%rowtype;
  v_to networking.attendees%rowtype;
  v_status text;
  v_from uuid;
  v_message text := nullif(pg_catalog.btrim(p_message), '');
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'sign in to request a meeting' using errcode = 'NW003';
  end if;

  select * into v_slot from networking.slots s where s.id = p_slot;
  if not found then
    raise exception 'slot not found' using errcode = 'NW005';
  end if;

  select * into v_to from networking.attendees a where a.id = p_to_attendee;
  if not found or v_to.event_id <> v_slot.event_id then
    raise exception 'this person is not available in this event' using errcode = 'NW003';
  end if;

  v_from := networking.my_attendee_id(v_slot.event_id);
  if v_from is null or v_from = v_to.id then
    raise exception 'you cannot request this meeting' using errcode = 'NW003';
  end if;

  select e.status into v_status from networking.events e where e.id = v_slot.event_id;
  if v_status is distinct from 'open' then
    raise exception 'event is not open' using errcode = 'NW006';
  end if;

  if not networking.can_request_meeting(v_from, v_to.id) then
    raise exception 'you cannot request a meeting with this person' using errcode = 'NW003';
  end if;

  if pg_catalog.char_length(v_message) > 300 then
    raise exception 'the message can be at most 300 characters' using errcode = '22023';
  end if;

  insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id, message)
  values (v_slot.event_id, v_from, v_to.id, v_slot.id, v_message)
  returning id into v_id;

  return v_id;
end;
$$;

comment on function networking.request_meeting(uuid, uuid, text) is
  'The caller asks `p_to_attendee` for slot `p_slot` with an optional message (max 300 characters). Returns the request id. Errors: NW003 not allowed (group rule, block, cross-event), NW005 slot not found, NW006 event not open, 22023 message too long, 23505 already requested.';

-- 3. Decline ----------------------------------------------------------------------------------
create or replace function networking.decline_meeting_request(p_request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_req networking.meeting_requests%rowtype;
  v_to networking.attendees%rowtype;
begin
  select * into v_req from networking.meeting_requests r where r.id = p_request;
  if not found then
    raise exception 'meeting request not found' using errcode = 'NW005';
  end if;

  select * into v_to from networking.attendees a where a.id = v_req.to_attendee_id;
  if v_uid is null or v_to.user_id is distinct from v_uid or v_to.status <> 'joined' then
    raise exception 'only the recipient can decline this request' using errcode = 'NW003';
  end if;

  select * into v_req from networking.meeting_requests r where r.id = p_request for update;
  if v_req.status <> 'pending' then
    raise exception 'request is no longer pending (%)', v_req.status using errcode = 'NW004';
  end if;

  -- meeting_requests_guard stamps responded_at.
  update networking.meeting_requests r set status = 'declined' where r.id = v_req.id;
end;
$$;

comment on function networking.decline_meeting_request(uuid) is
  'Recipient declines a pending request. Errors: NW003 not the recipient, NW004 already answered, cancelled or expired, NW005 not found.';

-- 4. Accept (same rules as before; adds the per-slot advisory lock) -----------------------------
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
  v_location uuid;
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
    -- Reserved locations matching a group are preferred, then sort_order, then name.
    select l.id into v_location
    from networking.locations l
    where l.event_id = v_event.id
      and l.active
      and (l.reserved_group_id is null or l.reserved_group_id in (v_from.group_id, v_to.group_id))
      and not exists (
        select 1 from networking.meetings m
        where m.slot_id = v_req.slot_id and m.location_id = l.id and m.status = 'scheduled'
      )
    order by (l.reserved_group_id is null), l.sort_order, l.name, l.id
    limit 1
    for update of l skip locked;

    if v_location is null then
      raise exception 'no free location in this slot' using errcode = 'NW002';
    end if;

    begin
      insert into networking.meetings (event_id, request_id, slot_id, location_id, attendee_a, attendee_b, status, created_by)
      values (v_event.id, v_req.id, v_req.slot_id, v_location, v_from.id, v_to.id, 'scheduled', v_uid)
      returning id into v_meeting;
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

  insert into networking.outbox (org_id, event_id, to_email, template, payload)
  values (
    v_event.org_id, v_event.id, v_from.email, 'meeting.accepted',
    jsonb_build_object('meeting_id', v_meeting, 'request_id', v_req.id, 'with_attendee_id', v_to.id)
  );

  insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, target_id, after)
  values (
    v_event.org_id, v_event.id, v_uid, 'meeting.accepted', 'meetings', v_meeting,
    jsonb_build_object('request_id', v_req.id, 'slot_id', v_req.slot_id, 'location_id', v_location)
  );

  return v_meeting;
end;
$$;

comment on function networking.accept_meeting_request(uuid) is
  'Recipient accepts a pending request: creates a scheduled meeting at a free location. Accepts in one slot run one at a time. Returns the meeting id. Errors: NW001 slot taken, NW002 no free location, NW003 not allowed, NW004 not pending, NW005 not found, NW006 event not open.';

-- Grants ----------------------------------------------------------------------------------------
revoke all on function networking.request_meeting(uuid, uuid, text) from public, anon;
revoke all on function networking.decline_meeting_request(uuid) from public, anon;
grant execute on function networking.request_meeting(uuid, uuid, text) to authenticated, service_role;
grant execute on function networking.decline_meeting_request(uuid) to authenticated, service_role;
