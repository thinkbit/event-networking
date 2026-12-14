-- NET-05-2 Slots & locations (Complete): attendee availability.
--
--  1. availability_blocks_guard (BEFORE INSERT on availability_blocks, SECURITY DEFINER):
--       - takes the same per-slot advisory lock as accept_meeting_request() and
--         organizer_book_meeting(), so a block and a booking in one slot never race;
--       - NW020 when the attendee already has a scheduled meeting in that slot ("cancel it first");
--       - expires the attendee's pending requests (sent or received) for that slot: they could
--         never be accepted any more (accept raises NW001 for a blocked slot).
--  2. meeting_requests_slot_not_blocked (BEFORE INSERT on meeting_requests, SECURITY DEFINER):
--       a request (or a proposal for a new time) for a slot the recipient blocked raises NW001,
--       the same "busy" answer as a meeting, so the sender never learns why.
--
-- No new table. availability_blocks keeps its RLS: the attendee reads/inserts/deletes only their own
-- rows, organizers and platform admins read; others learn only "busy" via attendee_busy_slots().

-- 1. Blocking a slot ---------------------------------------------------------------------------
create or replace function networking.availability_blocks_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Same per-slot lock as accept_meeting_request() / organizer_book_meeting() (released at commit).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('networking.slot:' || new.slot_id::text, 0));

  if exists (
    select 1 from networking.meeting_participants p
    where p.attendee_id = new.attendee_id
      and p.slot_id = new.slot_id
      and p.status = 'scheduled'
  ) then
    raise exception 'you have a meeting in this slot; cancel it first' using errcode = 'NW020';
  end if;

  update networking.meeting_requests r
  set status = 'expired'
  where r.slot_id = new.slot_id
    and r.status = 'pending'
    and (r.from_attendee_id = new.attendee_id or r.to_attendee_id = new.attendee_id);

  return new;
end;
$$;

revoke all on function networking.availability_blocks_guard() from public, anon, authenticated;

comment on function networking.availability_blocks_guard() is
  'NET-05-2: an attendee cannot block a slot in which they have a scheduled meeting (NW020: cancel it first). Blocking expires their pending requests for that slot. Takes the per-slot booking lock.';

create trigger availability_blocks_guard
  before insert on networking.availability_blocks
  for each row execute function networking.availability_blocks_guard();

-- 2. Requests for a blocked slot -----------------------------------------------------------------
create or replace function networking.meeting_requests_slot_not_blocked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from networking.availability_blocks b
    where b.attendee_id = new.to_attendee_id and b.slot_id = new.slot_id
  ) then
    -- Same answer as "has a meeting": the sender only learns that the slot is not free.
    raise exception 'this person is busy in this slot' using errcode = 'NW001';
  end if;
  return new;
end;
$$;

revoke all on function networking.meeting_requests_slot_not_blocked() from public, anon, authenticated;

comment on function networking.meeting_requests_slot_not_blocked() is
  'NET-05-2: a meeting request (or a proposal for a new time) for a slot the recipient marked unavailable raises NW001, without saying why.';

create trigger meeting_requests_slot_not_blocked
  before insert on networking.meeting_requests
  for each row execute function networking.meeting_requests_slot_not_blocked();
