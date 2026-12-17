-- NET-03-2 Interests & intents: attendee groups and group rules, enforced on the server.
--
-- The tables (attendee_groups, group_rules), their RLS and the rule check itself
-- (networking._group_pair_allowed, used by can_request_meeting, request_meeting,
-- accept_meeting_request and the matchmaking functions) already exist. This migration adds:
--
--   1. Group names are trimmed and inner spaces collapsed, like tag names, so "Buyer " and
--      "Buyer" cannot both exist (the unique index on lower(name) does the rest).
--   2. A request between groups that the event's rules do not allow fails with NW003 even when a
--      client inserts into networking.meeting_requests directly (before: a generic RLS 42501).
--      The RPC request_meeting() already answers NW003.
--
-- Rules are read live on every check, so a changed rule applies to the next request at once.
-- Nothing here touches existing requests: pending requests stay (accept_meeting_request still
-- checks the rule when the recipient accepts).

-- 1. Group names ------------------------------------------------------------------------------
create or replace function networking.attendee_groups_normalize()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.name := pg_catalog.regexp_replace(pg_catalog.btrim(new.name), '\s+', ' ', 'g');
  return new;
end;
$$;

create trigger attendee_groups_normalize
  before insert or update of name on networking.attendee_groups
  for each row execute function networking.attendee_groups_normalize();

revoke all on function networking.attendee_groups_normalize() from public, anon, authenticated;

-- 2. NW003 for a request the group rules do not allow -------------------------------------------
-- Answers only about the caller's own joined row and a person the caller can see (same event,
-- open event, no block), so it reveals nothing the caller cannot already read through
-- attendee_directory and group_rules. Anything else returns false and is left to RLS (42501).
create or replace function networking.group_rule_forbids_request(p_from uuid, p_to uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from networking.attendees f
    join networking.attendees t on t.event_id = f.event_id
    join networking.events e on e.id = f.event_id
    where f.id = p_from
      and t.id = p_to
      and f.id <> t.id
      and f.user_id = (select auth.uid())
      and f.status = 'joined'
      and e.status = 'open'
      and networking._attendee_visible_to(f.id, t.id)
      and not networking._group_pair_allowed(f.event_id, f.group_id, t.group_id)
  );
$$;

comment on function networking.group_rule_forbids_request(uuid, uuid) is
  'NET-03-2. True when `p_from` is the caller''s own joined row, `p_to` is visible to them in the same open event, and the event''s group rules do not allow from->to. Used by the meeting_requests insert trigger to answer NW003.';

revoke all on function networking.group_rule_forbids_request(uuid, uuid) from public, anon;
grant execute on function networking.group_rule_forbids_request(uuid, uuid) to authenticated, service_role;

-- Runs as the caller (not SECURITY DEFINER) so it can tell API clients from SECURITY DEFINER RPCs,
-- which do their own checks. BEFORE triggers run before the RLS WITH CHECK, so the client sees
-- NW003 instead of a generic permission error.
create or replace function networking.meeting_requests_group_rule()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated')
     and networking.group_rule_forbids_request(new.from_attendee_id, new.to_attendee_id) then
    raise exception 'the event''s group rules do not allow this meeting request' using errcode = 'NW003';
  end if;
  return new;
end;
$$;

create trigger meeting_requests_group_rule
  before insert on networking.meeting_requests
  for each row execute function networking.meeting_requests_group_rule();

revoke all on function networking.meeting_requests_group_rule() from public, anon, authenticated;
