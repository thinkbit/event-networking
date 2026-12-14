-- NET-SEC: whole-schema security checks. Runs after rls_test.sql; uses its tests.* helpers.
-- These look at the catalog, not at one module, so a table, function or bucket added later by
-- any module fails here when it breaks the rules in CLAUDE.md ("Supabase").
--   b...01 = org 1 owner, b...11 = Sample Attendee 01 (joined event 1)

\set ON_ERROR_STOP 1
\set QUIET 1

-- ------------------------------------------------------------------------------------------
-- 1. Every table has RLS on and a policy for each command
-- ------------------------------------------------------------------------------------------
select tests.ok((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
                 where n.nspname = 'networking' and c.relkind in ('r', 'p')) >= 31,
  'the audit sees the networking tables (at least 31)');

select tests.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'networking' and c.relkind in ('r', 'p') and not c.relrowsecurity),
  'every networking table has row level security enabled');

-- A command is covered when a policy names it, or when clients were never granted it (NET-07-5
-- revokes the writes of meeting_feedback instead of adding deny policies). Either way it is explicit.
select tests.ok(not exists (
  select 1
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) as cmd (name)
  where n.nspname = 'networking' and c.relkind in ('r', 'p')
    and has_table_privilege('authenticated', c.oid, cmd.name)
    and not exists (
      select 1 from pg_policies p
      where p.schemaname = n.nspname and p.tablename = c.relname and p.cmd in (cmd.name, 'ALL'))),
  'every networking table has an explicit policy for select, insert, update and delete (or no grant for it)');

select tests.ok(not exists (
  select 1 from pg_policies where schemaname in ('networking', 'storage') and roles <> '{authenticated}'::name[]),
  'every policy is limited to authenticated (none for anon or public)');

-- ------------------------------------------------------------------------------------------
-- 2. anon and public get nothing
-- ------------------------------------------------------------------------------------------
select tests.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'networking' and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
    and (has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger')
      or (c.relkind = 'S' and has_sequence_privilege('anon', c.oid, 'usage, select, update')))),
  'anon has no privilege on any networking table, view or sequence');

select tests.ok(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'networking' and p.prokind in ('f', 'p') and has_function_privilege('anon', p.oid, 'execute')),
  'anon cannot execute any networking function, trigger functions included');

select tests.ok(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'networking' and p.proname like '\_%' and has_function_privilege('authenticated', p.oid, 'execute')),
  'internal (_prefixed) functions are not executable by clients');

select tests.ok(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'networking' and p.prorettype = 'trigger'::regtype
    and has_function_privilege('authenticated', p.oid, 'execute')),
  'trigger functions are not executable by clients');

select tests.ok(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'networking' and p.prosecdef
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c = 'search_path='
                    or c = 'search_path=""' or c = 'search_path=''')),
  'every SECURITY DEFINER function pins an empty search_path');

-- ------------------------------------------------------------------------------------------
-- 3. Storage buckets: private, with size and type limits
-- ------------------------------------------------------------------------------------------
select tests.ok((select count(*) from storage.buckets) >= 1, 'there is at least one storage bucket');
select tests.ok(not exists (select 1 from storage.buckets where public),
  'every storage bucket is private');
select tests.ok(not exists (select 1 from storage.buckets where file_size_limit is null or file_size_limit <= 0),
  'every storage bucket has a size limit');
select tests.ok(not exists (select 1 from storage.buckets where file_size_limit > 5 * 1024 * 1024),
  'no storage bucket allows files over 5 MB');
select tests.ok(not exists (
  select 1 from storage.buckets
  where allowed_mime_types is null or cardinality(allowed_mime_types) = 0
     or allowed_mime_types && array['*/*', 'image/*', 'image/svg+xml', 'text/html', 'application/javascript']),
  'every storage bucket lists exact allowed file types (no wildcard, SVG, HTML or script)');

-- ------------------------------------------------------------------------------------------
-- 4. Commands nobody may run really are denied (each as the user likeliest to try it)
-- ------------------------------------------------------------------------------------------
-- True when running `stmt` is refused (42501) or changes no row.
create or replace function tests.denied(stmt text) returns boolean
language plpgsql as $$
declare n bigint;
begin
  execute stmt;
  get diagnostics n = row_count;
  return n = 0;
exception when insufficient_privilege then
  return true;
end;
$$;
grant execute on function tests.denied(text) to authenticated, anon;

begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner
select tests.ok(tests.denied($$update networking.audit_log set action = 'tampered'$$), 'an owner cannot edit the audit log');
select tests.ok(tests.denied($$delete from networking.audit_log$$), 'an owner cannot delete audit log rows');
select tests.ok(tests.denied($$update networking.meeting_participants set status = 'cancelled'$$), 'an owner cannot edit meeting_participants');
select tests.ok(tests.denied($$delete from networking.meeting_participants$$), 'an owner cannot delete meeting_participants');
select tests.ok(tests.denied($$insert into networking.organizations (slug, name) values ('sample-rogue-org', 'Sample Rogue Org')$$),
  'organizations cannot be inserted directly (create_organization() only)');
select tests.ok(tests.denied($$insert into networking.meeting_feedback (event_id, meeting_id, attendee_id, useful)
  select event_id, id, attendee_a, true from networking.meetings limit 1$$), 'meeting_feedback cannot be inserted directly');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- Sample Attendee 01
select tests.ok(tests.denied($$delete from networking.messages$$), 'an attendee cannot delete messages');
select tests.ok(tests.denied($$delete from networking.profiles where id = 'b0000000-0000-4000-8000-000000000011'$$),
  'a user cannot delete their own profiles row');
select tests.ok(tests.denied($$update networking.attendee_tags set kind = 'seek'$$), 'attendee_tags rows cannot be edited in place');
select tests.ok(tests.denied($$update networking.availability_blocks set slot_id = slot_id$$), 'availability_blocks rows cannot be edited in place');
select tests.ok(tests.denied($$update networking.attendee_blocks set blocked_attendee_id = blocked_attendee_id$$), 'attendee_blocks rows cannot be edited in place');
rollback;

-- anon can neither read nor call anything
begin;
set local role anon;
select tests.throws($$select count(*) from networking.events$$, '42501', 'anon cannot read events');
select tests.throws($$select count(*) from networking.attendee_directory$$, '42501', 'anon cannot read the directory view');
select tests.throws($$select networking.is_admin()$$, '42501', 'anon cannot call helper functions');
rollback;
