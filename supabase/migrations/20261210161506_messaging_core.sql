-- NET-07-1 Messaging & contacts: Core.
--
-- Chat between two attendees opens once they share a non-cancelled meeting (can_message()). The
-- `messages` table, its RLS policies (select: the two parties; insert: sender + can_message;
-- update: recipient, read_at only via messages_guard) and the thread index already exist in the data
-- foundation. This migration adds what the screens need and tightens one limit:
--
--   1. Messages are at most 1,000 characters (the foundation allowed 2,000).
--   2. send_message(recipient, body): the one way the app sends. It derives the sender from the
--      session, answers NW003 for every "not allowed" case (no accepted meeting, blocked, recipient
--      not in the event, to yourself, not signed in) so nothing leaks about why, validates the body
--      and stores it trimmed.
--   3. my_message_threads(event): one row per person the caller chats or has a meeting with, with the
--      last message, an unread count and whether the caller may still send. SECURITY INVOKER, so
--      messages and meetings stay behind their own RLS; people are read from attendee_directory, so
--      a blocked or removed person drops out of the list.
--
-- No new tables, so no new RLS policies. Marking a thread read is a plain UPDATE of read_at by the
-- recipient (policy messages_update_recipient + guard trigger), no RPC needed.

-- 1. 1,000 characters, and not only whitespace ---------------------------------------------------------------------------
alter table networking.messages drop constraint messages_body_length;
alter table networking.messages
  add constraint messages_body_length check (
    char_length(btrim(body, E' \t\n\r')) between 1 and 1000
  );

-- 2. send_message --------------------------------------------------------------------------------
create or replace function networking.send_message(p_recipient uuid, p_body text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_event uuid;
  v_me uuid;
  v_body text;
  v_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  select a.event_id into v_event
  from networking.attendees a
  where a.id = p_recipient and a.status = 'joined';

  if v_event is not null then
    v_me := networking.my_attendee_id(v_event);
  end if;

  -- One answer for every reason (unknown or removed recipient, not in the event, yourself, no
  -- accepted meeting, a block either way), so the caller learns nothing about the other person.
  if v_me is null
     or v_me = p_recipient
     or not networking.can_message(v_me, p_recipient) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  -- Normalize line endings and trim. (NUL cannot reach here: Postgres text cannot hold it, and the
  -- app strips it before calling.)
  v_body := pg_catalog.btrim(pg_catalog.replace(coalesce(p_body, ''), E'\r\n', E'\n'), E' \t\n\r');
  if pg_catalog.char_length(v_body) not between 1 and 1000 then
    raise exception 'message must be 1 to 1000 characters' using errcode = '23514';
  end if;

  insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body)
  values (v_event, v_me, p_recipient, v_body)
  returning id into v_id;

  return v_id;
end;
$$;

comment on function networking.send_message(uuid, text) is
  'NET-07-1. Sends a chat message from the caller to `p_recipient`. NW003 for every not-allowed case (no accepted meeting, block, not in the event, self, anon); 23514 when the trimmed body is not 1-1000 characters. Returns the message id.';

-- 3. my_message_threads ---------------------------------------------------------------------------
create or replace function networking.my_message_threads(p_event uuid)
returns table (
  other_attendee_id uuid,
  name text,
  company text,
  job_title text,
  photo_path text,
  last_body text,
  last_from_me boolean,
  last_at timestamptz,
  unread_count integer,
  can_send boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  with me as (
    select networking.my_attendee_id(p_event) as id
  ),
  partners as (
    select case when m.sender_attendee_id = me.id then m.recipient_attendee_id else m.sender_attendee_id end as other_id
    from networking.messages m, me
    where m.event_id = p_event and me.id in (m.sender_attendee_id, m.recipient_attendee_id)
    union
    select case when mt.attendee_a = me.id then mt.attendee_b else mt.attendee_a end
    from networking.meetings mt, me
    where mt.event_id = p_event and mt.status <> 'cancelled' and me.id in (mt.attendee_a, mt.attendee_b)
  )
  select
    d.id,
    d.name,
    d.company,
    d.job_title,
    d.photo_path,
    last.body,
    last.sender_attendee_id = me.id,
    last.created_at,
    (
      select pg_catalog.count(*)::integer
      from networking.messages u
      where u.event_id = p_event
        and u.sender_attendee_id = d.id
        and u.recipient_attendee_id = me.id
        and u.read_at is null
    ),
    networking.can_message(me.id, d.id)
  from me
  join partners p on me.id is not null
  join networking.attendee_directory d on d.id = p.other_id and d.event_id = p_event
  left join lateral (
    select m.body, m.sender_attendee_id, m.created_at
    from networking.messages m
    where m.event_id = p_event
      and ((m.sender_attendee_id = me.id and m.recipient_attendee_id = d.id)
        or (m.sender_attendee_id = d.id and m.recipient_attendee_id = me.id))
    order by m.created_at desc, m.id desc
    limit 1
  ) last on true
  where d.id <> me.id
  order by last.created_at desc nulls last, d.name, d.id;
$$;

comment on function networking.my_message_threads(uuid) is
  'NET-07-1. The caller''s chat threads in an event: people they exchanged messages with or share a non-cancelled meeting with (and may still see), with last message, unread count and can_send. Newest message first, people without messages last. Empty for anyone who has not joined the event.';

-- Grants: signed-in users only. ---------------------------------------------------------------
revoke all on function networking.send_message(uuid, text) from public, anon;
grant execute on function networking.send_message(uuid, text) to authenticated, service_role;
revoke all on function networking.my_message_threads(uuid) from public, anon;
grant execute on function networking.my_message_threads(uuid) to authenticated, service_role;
