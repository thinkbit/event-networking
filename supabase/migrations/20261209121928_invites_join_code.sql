-- NET-01-2 Events & organizers: Complete (attendee invites and join code).
--
-- 1. import_invites(event, rows): organizers of the event add invited attendees in ONE statement.
--    Rows whose email already exists in the event (or repeats within the batch) are skipped by
--    ON CONFLICT on attendees_event_email_key, so importing the same file twice adds nobody new,
--    even when two imports race. Each NEW attendee gets one queued `event.invite` outbox row
--    (nothing sends real email) and the import is written to the audit log.
-- 2. regenerate_join_code(event): owners/admins replace the event's join code; the old code then
--    fails in join_event() with NW005.
-- No new tables.

-- ---------------------------------------------------------------------------------------------
-- 1. import_invites
-- ---------------------------------------------------------------------------------------------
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

  -- group_id must belong to this event: the composite FK attendees_group_fk enforces it (23503).
  with incoming as (
    select
      pg_catalog.lower(pg_catalog.btrim(r.email)) as email,
      pg_catalog.btrim(r.name) as name,
      nullif(pg_catalog.btrim(r.company), '') as company,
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

comment on function networking.import_invites(uuid, jsonb) is
  'Organizers of the event: adds rows [{name, email, company, group_id}] as invited attendees, skipping emails already in the event; queues one event.invite outbox row per new attendee. Returns {submitted, added, skipped}. Errors: NW003, NW005, 22023, 23503 (group of another event), 23514 (invalid row).';

revoke all on function networking.import_invites(uuid, jsonb) from public, anon;
grant execute on function networking.import_invites(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. regenerate_join_code
-- ---------------------------------------------------------------------------------------------
create or replace function networking.regenerate_join_code(event uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_event networking.events%rowtype;
  v_code text;
  v_try integer := 0;
  v_found boolean;
begin
  select * into v_event from networking.events e where e.id = event;
  v_found := found;
  if v_uid is null or not v_found or not networking.has_org_role(v_event.org_id, array['owner', 'admin']) then
    -- Unknown events and events of other orgs answer the same way.
    if v_uid is not null and v_found and networking.is_org_member(v_event.org_id) then
      raise exception 'only owners and admins regenerate the join code' using errcode = 'NW003';
    end if;
    raise exception 'event not found' using errcode = 'NW005';
  end if;

  loop
    v_try := v_try + 1;
    v_code := networking.new_join_code();
    begin
      update networking.events e set join_code = v_code where e.id = event;
      exit;
    exception when unique_violation then
      if v_try >= 5 then
        raise;
      end if;
    end;
  end loop;

  insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, target_id)
  values (v_event.org_id, event, v_uid, 'event.join_code_regenerated', 'events', event);

  return v_code;
end;
$$;

comment on function networking.regenerate_join_code(uuid) is
  'Owners/admins: gives the event a new join code (the old one stops working, NW005 in join_event). Returns the new code. Errors: NW003 (staff), NW005 (unknown event or another org).';

revoke all on function networking.regenerate_join_code(uuid) from public, anon;
grant execute on function networking.regenerate_join_code(uuid) to authenticated;
