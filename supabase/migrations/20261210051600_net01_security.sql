-- NET-01-3 Events & organizers: Test (security fixes).
--
-- 1. Join rate limit. Postgres rolls back everything a function wrote when it raises, so
--    join_event() cannot log its own failures. Instead the app calls record_join_failure() (its own
--    request, so the row is kept) after every failed join, and join_event() refuses with NW012 once
--    the caller has 10 failures in 15 minutes, before looking the code up. Valid and invalid codes
--    then get the same answer, so guessing reveals nothing. Unknown codes always answer NW005.
-- 2. CSV formula injection. import_invites() stores name and company cells that start with
--    =, +, -, @, tab or carriage return as text by prefixing a single quote (OWASP), and rejects
--    emails that start with =, +, - or @. The app does the same before calling it.

-- ---------------------------------------------------------------------------------------------
-- 1. join_failures + record_join_failure() + join_event() rate limit
-- ---------------------------------------------------------------------------------------------
create table networking.join_failures (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index join_failures_user_created_idx on networking.join_failures (user_id, created_at desc);

comment on table networking.join_failures is
  'Failed join_event() attempts per user, written only by record_join_failure(). Read by join_event() for the rate limit (10 per 15 minutes).';

alter table networking.join_failures enable row level security;

-- Users may see their own rows; nobody writes them directly (record_join_failure() is SECURITY DEFINER).
create policy "join_failures_select_own" on networking.join_failures for select to authenticated
  using (user_id = (select auth.uid()));
create policy "join_failures_insert_none" on networking.join_failures for insert to authenticated
  with check (false);
create policy "join_failures_update_none" on networking.join_failures for update to authenticated
  using (false) with check (false);
create policy "join_failures_delete_none" on networking.join_failures for delete to authenticated
  using (false);

revoke all on networking.join_failures from anon;
revoke insert, update, delete, truncate on networking.join_failures from authenticated;

-- Internal: failures of `uid` in the last 15 minutes. Not granted to clients.
create or replace function networking._join_failures_recent(uid uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.count(*)::integer
  from networking.join_failures f
  where f.user_id = uid and f.created_at > pg_catalog.now() - interval '15 minutes';
$$;

revoke all on function networking._join_failures_recent(uuid) from public, anon, authenticated;

create or replace function networking.record_join_failure()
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
  delete from networking.join_failures f
  where f.user_id = v_uid and f.created_at < pg_catalog.now() - interval '1 day';
  insert into networking.join_failures (user_id) values (v_uid);
end;
$$;

comment on function networking.record_join_failure() is
  'Records one failed join attempt for the caller (called by the app after join_event() fails). 10 failures in 15 minutes make join_event() answer NW012.';

revoke all on function networking.record_join_failure() from public, anon;
grant execute on function networking.record_join_failure() to authenticated;

create or replace function networking.join_event(code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_event networking.events%rowtype;
  v_email text;
  v_name text;
  v_attendee networking.attendees%rowtype;
begin
  if v_uid is null then
    raise exception 'sign in to join an event' using errcode = 'NW003';
  end if;

  -- NET-01-3: per-user rate limit. Once the caller has 10 failed join attempts in 15 minutes
  -- (recorded by record_join_failure()), every code answers NW012, valid or not, so guessing
  -- codes reveals nothing more. Checked before the code lookup.
  if networking._join_failures_recent(v_uid) >= 10 then
    raise exception 'too many join attempts, try again later' using errcode = 'NW012';
  end if;

  select * into v_event from networking.events e where e.join_code = upper(btrim(coalesce(code, '')));
  if not found then
    raise exception 'unknown join code' using errcode = 'NW005';
  end if;
  if v_event.status <> 'open' then
    raise exception 'this event is not open for joining' using errcode = 'NW006';
  end if;

  select * into v_attendee
  from networking.attendees a
  where a.event_id = v_event.id and a.user_id = v_uid;
  if found then
    if v_attendee.status = 'removed' then
      raise exception 'you were removed from this event' using errcode = 'NW003';
    end if;
    if v_attendee.status = 'invited' then
      update networking.attendees a set status = 'joined' where a.id = v_attendee.id;
    end if;
    return v_attendee.id;
  end if;

  select lower(u.email), coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name')
  into v_email, v_name
  from auth.users u
  where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null then
    raise exception 'confirm your email before joining' using errcode = 'NW003';
  end if;

  insert into networking.profiles (id, email, display_name)
  values (v_uid, v_email, v_name)
  on conflict (id) do nothing;

  select * into v_attendee
  from networking.attendees a
  where a.event_id = v_event.id and lower(a.email) = v_email
  for update;
  if found then
    if v_attendee.user_id is not null or v_attendee.status = 'removed' then
      raise exception 'this invite cannot be used by your account' using errcode = 'NW003';
    end if;
    update networking.attendees a
    set user_id = v_uid, status = 'joined'
    where a.id = v_attendee.id;
    return v_attendee.id;
  end if;

  if v_event.join_mode <> 'open' then
    raise exception 'this event is invite-only' using errcode = 'NW007';
  end if;

  select coalesce(nullif(btrim(p.display_name), ''), split_part(v_email, '@', 1)) into v_name
  from networking.profiles p where p.id = v_uid;

  insert into networking.attendees (event_id, user_id, email, name, status)
  values (v_event.id, v_uid, v_email, v_name, 'joined')
  returning id into v_attendee.id;

  return v_attendee.id;
end;
$$;

comment on function networking.join_event(text) is
  'Links (or, for open events, creates) the caller''s attendee row for the event with this join code. Returns the attendee id. Errors: NW003, NW005, NW006, NW007, NW012 (rate limited: 10 failed attempts in 15 minutes).';

revoke all on function networking.join_event(text) from public, anon;
grant execute on function networking.join_event(text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. import_invites(): formula cells stored as text
-- ---------------------------------------------------------------------------------------------
-- Internal: prefixes a single quote to text that a spreadsheet would read as a formula.
create or replace function networking._csv_safe_text(value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when value ~ '^[=+@\t\r-]' then '''' || value else value end;
$$;

revoke all on function networking._csv_safe_text(text) from public, anon, authenticated;

create or replace function networking.import_invites(event uuid, rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_event networking.events%rowtype;
  v_submitted integer;
  v_added integer;
begin
  if v_uid is null or not networking.can_manage_event(event) then
    raise exception 'only organizers of this event import invites' using errcode = 'NW003';
  end if;

  select * into v_event from networking.events e where e.id = event;
  if not found then
    raise exception 'event not found' using errcode = 'NW005';
  end if;

  if rows is null or pg_catalog.jsonb_typeof(rows) <> 'array' then
    raise exception 'rows must be a JSON array' using errcode = '22023';
  end if;
  v_submitted := pg_catalog.jsonb_array_length(rows);
  if v_submitted > 2000 then
    raise exception 'at most 2000 rows per import' using errcode = '22023';
  end if;

  -- NET-01-3: an email that starts like a spreadsheet formula is never stored.
  if exists (
    select 1 from pg_catalog.jsonb_to_recordset(rows) as r (email text)
    where pg_catalog.btrim(coalesce(r.email, '')) ~ '^[=+@\t\r-]'
  ) then
    raise exception 'an email cannot start with =, +, -, or @' using errcode = '23514';
  end if;

  -- group_id must belong to this event: the composite FK attendees_group_fk enforces it (23503).
  with incoming as (
    select
      pg_catalog.lower(pg_catalog.btrim(r.email)) as email,
      networking._csv_safe_text(pg_catalog.btrim(r.name)) as name,
      networking._csv_safe_text(nullif(pg_catalog.btrim(r.company), '')) as company,
      r.group_id
    from pg_catalog.jsonb_to_recordset(rows) as r (name text, email text, company text, group_id uuid)
  ),
  inserted as (
    insert into networking.attendees (event_id, email, name, company, group_id, status)
    select event, i.email, i.name, i.company, i.group_id, 'invited'
    from incoming i
    on conflict (event_id, (pg_catalog.lower(email))) do nothing
    returning id, email, name
  ),
  queued as (
    insert into networking.outbox (org_id, event_id, to_email, template, payload)
    select
      v_event.org_id, event, ins.email, 'event.invite',
      pg_catalog.jsonb_build_object(
        'attendee_id', ins.id,
        'name', ins.name,
        'event_name', v_event.name,
        'join_code', v_event.join_code
      )
    from inserted ins
    returning 1
  )
  select pg_catalog.count(*) into v_added from inserted;

  insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, after)
  values (
    v_event.org_id, event, v_uid, 'attendees.imported', 'attendees',
    pg_catalog.jsonb_build_object('submitted', v_submitted, 'added', v_added)
  );

  return pg_catalog.jsonb_build_object('submitted', v_submitted, 'added', v_added, 'skipped', v_submitted - v_added);
end;
$$;

revoke all on function networking.import_invites(uuid, jsonb) from public, anon;
grant execute on function networking.import_invites(uuid, jsonb) to authenticated;
