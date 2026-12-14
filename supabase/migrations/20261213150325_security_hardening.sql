-- NET-SEC: security hardening (RLS audit follow-up).
--
-- 1. Every table now has an explicit policy for every command (select, insert, update, delete).
--    A command that nobody may run gets a `using (false)` / `with check (false)` policy named
--    <table>_<command>_none. Behaviour does not change (RLS already denied them by default); the
--    point is that "no policy" can no longer be mistaken for "forgotten", and the audit in
--    SECURITY.md and supabase/tests/security_hardening.test.sql can check that none is missing.
--    Writes that happen through SECURITY DEFINER functions or triggers (meeting_participants,
--    audit_log) run as the table owner and are not affected. meeting_feedback is left as NET-07-5
--    designed it (one SELECT policy; insert, update and delete are revoked from clients), and the
--    audit test accepts a revoked privilege as an explicit denial too.
-- 2. Four trigger functions were executable by clients: the three added by NET-04-5 and NET-06-5
--    by `anon` and `authenticated` (Postgres grants EXECUTE to PUBLIC on new functions), and
--    attendees_photo_path_guard() by `authenticated`. A trigger function cannot be called directly,
--    so this was not exploitable, but `anon` must get nothing in this app and clients need no
--    trigger function. Triggers keep firing: EXECUTE is checked when a trigger is created, not when it fires.

-- ---------------------------------------------------------------------------------------------
-- 1. Explicit deny policies
-- ---------------------------------------------------------------------------------------------
create policy "attendee_blocks_update_none" on networking.attendee_blocks for update to authenticated
  using (false) with check (false);

create policy "attendee_tags_update_none" on networking.attendee_tags for update to authenticated
  using (false) with check (false);

create policy "audit_log_update_none" on networking.audit_log for update to authenticated
  using (false) with check (false);
create policy "audit_log_delete_none" on networking.audit_log for delete to authenticated
  using (false);

create policy "availability_blocks_update_none" on networking.availability_blocks for update to authenticated
  using (false) with check (false);

create policy "matchmaking_pins_update_none" on networking.matchmaking_pins for update to authenticated
  using (false) with check (false);

create policy "meeting_participants_insert_none" on networking.meeting_participants for insert to authenticated
  with check (false);
create policy "meeting_participants_update_none" on networking.meeting_participants for update to authenticated
  using (false) with check (false);
create policy "meeting_participants_delete_none" on networking.meeting_participants for delete to authenticated
  using (false);

create policy "messages_delete_none" on networking.messages for delete to authenticated
  using (false);

create policy "organizations_insert_none" on networking.organizations for insert to authenticated
  with check (false);

create policy "profiles_delete_none" on networking.profiles for delete to authenticated
  using (false);

-- ---------------------------------------------------------------------------------------------
-- 2. Trigger functions: nothing for PUBLIC, anon or authenticated
-- ---------------------------------------------------------------------------------------------
revoke all on function networking.matchmaking_settings_stamp() from public, anon, authenticated;
revoke all on function networking.matchmaking_pins_stamp() from public, anon, authenticated;
revoke all on function networking.request_limits_stamp() from public, anon, authenticated;
revoke all on function networking.attendees_photo_path_guard() from public, anon, authenticated;
