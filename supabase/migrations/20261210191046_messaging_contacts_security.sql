-- NET-07-3 Messaging & contacts: Test (security fixes).
--
-- 1. Message rate limit (NW014). An attendee can send at most 20 messages per minute, counted per
--    sending attendee across all their threads. A BEFORE INSERT trigger enforces it, so the limit
--    holds for send_message() and for direct inserts (the foundation's insert policy still allows
--    them). The count is taken under a per-sender advisory lock, so parallel sends cannot both get
--    past it. The trigger only counts when the sender is the caller's own attendee row: a forged
--    sender is refused by RLS (42501) and must not learn how much someone else has been sending.
-- 2. Message times come from the server. A direct insert could set created_at to any value: a date
--    in the future pinned the message to the top of the other person's list, and a date in the
--    past put it outside the rate-limit window. For signed-in callers the trigger now sets
--    created_at to now(). Seeds and maintenance scripts (no signed-in user) keep their values.
-- 3. Wrong badge codes are rate-limited (NW015), the same way as wrong join codes (NET-01-3):
--    save_contact_by_badge() cannot record its own failures (its error rolls back what it wrote),
--    so the app calls record_badge_failure() after an NW005. Once a user has 10 wrong codes in 15
--    minutes, every code answers NW015 (valid or not), checked before the lookup. Badge codes stay
--    32 hex characters from gen_random_uuid() (122 random bits), so guessing is impractical anyway;
--    a client that calls the RPC directly and skips record_badge_failure() is not counted (the same
--    limitation as issue NET-01-B01 for join codes).
-- 4. Scanned contacts only through save_contact_by_badge(). The foundation's insert policy let an
--    attendee insert a contact with source 'qr' for anyone they could see, without the badge code.
--    Such a row counts as "scanned" in the sponsor lead report (NET-08-5), so a sponsor could list
--    people who never shared their badge, and it skipped the badge rate limit. The app never
--    inserts contacts directly: 'qr' rows come from save_contact_by_badge() and 'meeting' rows from
--    the meetings_add_contacts trigger (both SECURITY DEFINER). Direct inserts are now refused.

-- ---------------------------------------------------------------------------------------------
-- 1 + 2. messages: server-side created_at and the per-attendee rate limit
-- ---------------------------------------------------------------------------------------------
create index if not exists messages_sender_created_idx
  on networking.messages (sender_attendee_id, created_at desc);

create or replace function networking.messages_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Seeds and maintenance scripts run without a signed-in user: keep their values, no limit.
  if (select auth.uid()) is null then
    return new;
  end if;

  new.created_at := pg_catalog.now();

  -- Someone else's attendee row: RLS refuses the insert (42501). Do not count or lock for it.
  if not networking.is_my_attendee(new.sender_attendee_id) then
    return new;
  end if;

  -- One send per sender at a time, so two parallel sends cannot both pass the count.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('networking.messages.sender:' || new.sender_attendee_id::text, 0)
  );
  if (
    select pg_catalog.count(*)
    from networking.messages m
    where m.sender_attendee_id = new.sender_attendee_id
      and m.created_at > pg_catalog.now() - interval '1 minute'
  ) >= 20 then
    raise exception 'too many messages, wait a minute' using errcode = 'NW014';
  end if;

  return new;
end;
$$;

comment on function networking.messages_before_insert() is
  'NET-07-3. Before insert on messages, for signed-in callers: created_at = now(), and at most 20 messages per minute per sending attendee (NW014).';

create trigger messages_before_insert
  before insert on networking.messages
  for each row execute function networking.messages_before_insert();

revoke all on function networking.messages_before_insert() from public, anon, authenticated;

comment on function networking.send_message(uuid, text) is
  'NET-07-1. Sends a chat message from the caller to `p_recipient`. NW003 for every not-allowed case (no accepted meeting, block, not in the event, self, anon); 23514 when the trimmed body is not 1-1000 characters; NW014 after 20 messages in a minute (NET-07-3). Returns the message id.';

-- ---------------------------------------------------------------------------------------------
-- 3. badge_failures + record_badge_failure() + save_contact_by_badge() rate limit
-- ---------------------------------------------------------------------------------------------
create table networking.badge_failures (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index badge_failures_user_created_idx on networking.badge_failures (user_id, created_at desc);

comment on table networking.badge_failures is
  'NET-07-3. Wrong badge codes per user, written only by record_badge_failure(). Read by save_contact_by_badge() for the rate limit (10 per 15 minutes). Not event-scoped: guesses count across events.';

alter table networking.badge_failures enable row level security;

-- Users may see their own rows; nobody writes them directly (record_badge_failure() is SECURITY DEFINER).
create policy "badge_failures_select_own" on networking.badge_failures for select to authenticated
  using (user_id = (select auth.uid()));
create policy "badge_failures_insert_none" on networking.badge_failures for insert to authenticated
  with check (false);
create policy "badge_failures_update_none" on networking.badge_failures for update to authenticated
  using (false) with check (false);
create policy "badge_failures_delete_none" on networking.badge_failures for delete to authenticated
  using (false);

revoke all on networking.badge_failures from anon;
revoke insert, update, delete, truncate on networking.badge_failures from authenticated;

-- Internal: wrong badge codes of `uid` in the last 15 minutes. Not granted to clients.
create or replace function networking._badge_failures_recent(uid uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.count(*)::integer
  from networking.badge_failures f
  where f.user_id = uid and f.created_at > pg_catalog.now() - interval '15 minutes';
$$;

revoke all on function networking._badge_failures_recent(uuid) from public, anon, authenticated;

create or replace function networking.record_badge_failure()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'sign in first' using errcode = 'NW003';
  end if;
  -- Keep the table small: rows older than a day never count.
  delete from networking.badge_failures f
  where f.user_id = v_uid and f.created_at < pg_catalog.now() - interval '1 day';
  insert into networking.badge_failures (user_id) values (v_uid);
end;
$$;

comment on function networking.record_badge_failure() is
  'NET-07-3. Records one wrong badge code for the caller (called by the app after save_contact_by_badge() answers NW005). 10 in 15 minutes make save_contact_by_badge() answer NW015.';

revoke all on function networking.record_badge_failure() from public, anon;
grant execute on function networking.record_badge_failure() to authenticated, service_role;

-- Same body as the NET-07-2 version, plus the rate limit first.
create or replace function networking.save_contact_by_badge(code text, note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target networking.attendees%rowtype;
  v_me uuid;
  v_id uuid;
begin
  -- NET-07-3: 10 wrong codes in 15 minutes (recorded by record_badge_failure()) and every code
  -- answers NW015, valid or not, so guessing reveals nothing more. Checked before the lookup.
  if networking._badge_failures_recent((select auth.uid())) >= 10 then
    raise exception 'too many wrong badge codes, try again later' using errcode = 'NW015';
  end if;

  select * into v_target from networking.attendees a where a.badge_code = btrim(coalesce(code, ''));
  if not found or v_target.status <> 'joined' then
    raise exception 'unknown badge' using errcode = 'NW005';
  end if;

  v_me := networking.my_attendee_id(v_target.event_id);
  if v_me is null then
    raise exception 'unknown badge' using errcode = 'NW005';
  end if;
  if v_me = v_target.id or networking._is_blocked_between(v_me, v_target.id) then
    raise exception 'cannot save this contact' using errcode = 'NW003';
  end if;

  insert into networking.contacts (event_id, owner_attendee_id, contact_attendee_id, note, source)
  values (v_target.event_id, v_me, v_target.id, nullif(btrim(note), ''), 'qr')
  on conflict (owner_attendee_id, contact_attendee_id)
    do update set note = coalesce(excluded.note, networking.contacts.note),
                  source = 'qr'
  returning id into v_id;

  return v_id;
end;
$$;

comment on function networking.save_contact_by_badge(text, text) is
  'Caller saves the attendee whose badge_code was scanned as a contact (source qr; a contact that came from a held meeting becomes qr, keeping its note). Returns the contact id. Errors: NW003, NW005, NW015 (10 wrong codes in 15 minutes, NET-07-3).';

revoke all on function networking.save_contact_by_badge(text, text) from public, anon;
grant execute on function networking.save_contact_by_badge(text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 4. contacts: no direct inserts (save_contact_by_badge() and the held-meeting trigger only)
-- ---------------------------------------------------------------------------------------------
drop policy "contacts_insert_owner" on networking.contacts;
create policy "contacts_insert_none" on networking.contacts for insert to authenticated
  with check (false);

comment on policy "contacts_insert_none" on networking.contacts is
  'NET-07-3. Contacts are created only by save_contact_by_badge() (source qr) and the meetings_add_contacts trigger (source meeting), both SECURITY DEFINER.';
