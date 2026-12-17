-- Fix #89: creating an event with `insert ... returning` (supabase-js `.insert().select()`) failed
-- with 42501 for org owners and admins.
--
-- PostgreSQL checks the SELECT policy against the new row of an INSERT ... RETURNING. The old
-- policy called networking.can_manage_event(id), a STABLE function that looks the event up in
-- networking.events; its snapshot cannot see the row being inserted, so it returned false.
--
-- networking.is_org_member(org_id) gives the same answer for existing rows (owner/admin/staff of
-- the event's organization, exactly what can_manage_event checks) but reads the row's own org_id,
-- so it also works for the row being inserted. Who can read events does not change.

drop policy if exists "events_select_staff_attendee_or_platform" on networking.events;

create policy "events_select_staff_attendee_or_platform"
  on networking.events for select
  to authenticated
  using (
    networking.is_org_member(org_id)
    or networking.is_event_attendee(id)
    or (select networking.is_admin())
  );
