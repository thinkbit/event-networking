-- NET-01-1 Events & organizers: Core.
--
-- 1. Only owners and admins edit an event (name, dates, venue, time zone, status, ...). Staff keep
--    read access through events_select_staff_attendee_or_platform and run the event through the
--    event-scoped tables, but no longer update the events row itself.
-- 2. Event status follows the lifecycle draft -> open -> closed (mirrored by
--    canTransitionEventStatus() in src/lib/domain/events.ts). Other changes raise NW004.
-- 3. add_org_role(org, email, role): owners/admins add an organizer by the email of an existing
--    account (profiles are only readable for org staff, so the app cannot look the person up itself).
--    Changing and removing roles stays with plain update/delete under the org_roles policies; the
--    org_roles_keep_owner trigger still refuses to remove or demote the last owner (23514).

-- ---------------------------------------------------------------------------------------------
-- 1. events: update is owner/admin only
-- ---------------------------------------------------------------------------------------------
drop policy if exists "events_update_staff" on networking.events;

create policy "events_update_org_managers"
  on networking.events for update
  to authenticated
  using (networking.has_org_role(org_id, array['owner', 'admin']))
  with check (networking.has_org_role(org_id, array['owner', 'admin']));

-- ---------------------------------------------------------------------------------------------
-- 2. events: status lifecycle
-- ---------------------------------------------------------------------------------------------
create or replace function networking.events_status_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status
     and not (
       (old.status = 'draft' and new.status = 'open')
       or (old.status = 'open' and new.status = 'closed')
     ) then
    raise exception 'an event cannot move from % to %', old.status, new.status
      using errcode = 'NW004', hint = 'allowed: draft -> open, open -> closed';
  end if;
  return new;
end;
$$;

comment on function networking.events_status_transition() is
  'Event status lifecycle: draft -> open -> closed. Mirrors canTransitionEventStatus() in src/lib/domain/events.ts.';

create trigger events_status_transition
  before update of status on networking.events
  for each row execute function networking.events_status_transition();

revoke all on function networking.events_status_transition() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. add_org_role(org, email, role)
-- ---------------------------------------------------------------------------------------------
create or replace function networking.add_org_role(org uuid, member_email text, member_role text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := pg_catalog.lower(pg_catalog.btrim(coalesce(member_email, '')));
  v_profile uuid;
  v_id uuid;
begin
  -- The caller first: owners/admins of this org only; only owners grant the owner role.
  if v_uid is null or not networking.has_org_role(org, array['owner', 'admin']) then
    raise exception 'only owners and admins add organizers' using errcode = 'NW003';
  end if;
  if member_role is null or member_role not in ('owner', 'admin', 'staff') then
    raise exception 'unknown organizer role: %', member_role using errcode = '22023';
  end if;
  if member_role = 'owner' and not networking.has_org_role(org, array['owner']) then
    raise exception 'only owners grant the owner role' using errcode = 'NW003';
  end if;

  select p.id into v_profile
  from networking.profiles p
  where pg_catalog.lower(p.email) = v_email
  limit 1;

  if v_profile is null then
    select u.id into v_profile
    from auth.users u
    where pg_catalog.lower(u.email) = v_email
    limit 1;
  end if;

  if v_email = '' or v_profile is null then
    raise exception 'no account uses this email' using errcode = 'NW005';
  end if;

  -- An account can exist before its profile row (sign-up trigger); make sure it is there.
  insert into networking.profiles (id, email)
  select u.id, u.email from auth.users u where u.id = v_profile
  on conflict (id) do nothing;

  if exists (select 1 from networking.org_roles r where r.org_id = org and r.profile_id = v_profile) then
    raise exception 'this person is already an organizer' using errcode = '23505';
  end if;

  insert into networking.org_roles (org_id, profile_id, role)
  values (org, v_profile, member_role)
  returning id into v_id;

  return v_id;
end;
$$;

comment on function networking.add_org_role(uuid, text, text) is
  'Owners/admins add an existing account as owner/admin/staff of the org (owner role: owners only). Returns the org_roles id. Errors: NW003 (not allowed), NW005 (no account with that email), 23505 (already an organizer), 22023 (unknown role).';

revoke all on function networking.add_org_role(uuid, text, text) from public, anon;
grant execute on function networking.add_org_role(uuid, text, text) to authenticated;
