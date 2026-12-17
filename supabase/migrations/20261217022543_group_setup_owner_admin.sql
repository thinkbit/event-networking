-- Bug #90 (NET-E2E-B02): staff could change an event's group rules.
--
-- Group rules and the groups they point at are event setup, which belongs to the organization's
-- owners and admins (SCOPE.md: staff "run the event day"). The write policies on
-- networking.group_rules and networking.attendee_groups used can_manage_event(), which includes
-- staff, so a staff member could tick or untick rules, and delete a group (which removes its rules
-- through the foreign key cascade), rename it or add new ones.
--
--   * New helper networking.can_configure_event(event): the caller is owner or admin of the
--     event's organization. Like can_manage_event it answers only about the caller.
--   * INSERT/UPDATE/DELETE on group_rules and attendee_groups now use it. SELECT is unchanged:
--     staff (and the event's attendees, and platform admins) still read groups and rules.
--   * Putting an attendee in a group (attendees.group_id) is unchanged: any org role may still do
--     that on the event day.
--   * duplicate_event() already requires owner/admin and writes as SECURITY DEFINER; the
--     attendee_groups_block_delete trigger (NW019) still applies on top of the new policy.

create or replace function networking.can_configure_event(event uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from networking.events e
    join networking.org_roles r on r.org_id = e.org_id
    where e.id = event
      and r.profile_id = (select auth.uid())
      and r.role in ('owner', 'admin')
  );
$$;

comment on function networking.can_configure_event(uuid) is
  'True when the caller is owner/admin of the event''s organization (event setup such as groups and group rules; staff excluded).';

revoke all on function networking.can_configure_event(uuid) from public, anon;
grant execute on function networking.can_configure_event(uuid) to authenticated, service_role;

-- group_rules -----------------------------------------------------------------------------------
drop policy "group_rules_insert" on networking.group_rules;
drop policy "group_rules_update" on networking.group_rules;
drop policy "group_rules_delete" on networking.group_rules;

create policy "group_rules_insert" on networking.group_rules for insert to authenticated
  with check (networking.can_configure_event(event_id));
create policy "group_rules_update" on networking.group_rules for update to authenticated
  using (networking.can_configure_event(event_id)) with check (networking.can_configure_event(event_id));
create policy "group_rules_delete" on networking.group_rules for delete to authenticated
  using (networking.can_configure_event(event_id));

-- attendee_groups -------------------------------------------------------------------------------
drop policy "attendee_groups_insert" on networking.attendee_groups;
drop policy "attendee_groups_update" on networking.attendee_groups;
drop policy "attendee_groups_delete" on networking.attendee_groups;

create policy "attendee_groups_insert" on networking.attendee_groups for insert to authenticated
  with check (networking.can_configure_event(event_id));
create policy "attendee_groups_update" on networking.attendee_groups for update to authenticated
  using (networking.can_configure_event(event_id)) with check (networking.can_configure_event(event_id));
create policy "attendee_groups_delete" on networking.attendee_groups for delete to authenticated
  using (networking.can_configure_event(event_id));
