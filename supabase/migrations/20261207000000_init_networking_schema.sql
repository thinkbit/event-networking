-- Init: app schema, grants and platform user roles.
-- Every table of this app lives in the `networking` schema and MUST have RLS enabled.
-- After applying, expose the schema: Supabase Dashboard -> Project Settings -> API -> Exposed schemas.

create schema if not exists networking;

-- PostgREST roles need USAGE to reach the schema. Row access is controlled by grants + RLS.
-- anon gets USAGE only: no table or function in this schema is granted to anon.
grant usage on schema networking to anon, authenticated, service_role;

-- Future tables/functions/sequences created by migrations get grants for signed-in users and the
-- service role only. This is only safe because every table enables RLS (no policy = no rows).
-- Functions are also granted to PUBLIC by Postgres itself; every migration revokes that explicitly.
alter default privileges in schema networking
  grant all on tables to authenticated, service_role;
alter default privileges in schema networking
  grant all on routines to authenticated, service_role;
alter default privileges in schema networking
  grant all on sequences to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- user_roles: PLATFORM role per auth user. Users without a row are 'user'.
-- Platform admins (operators of the app) can READ every org; they never write org data.
-- ---------------------------------------------------------------------------
create table networking.user_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'user')),
  created_at timestamptz not null default now()
);

comment on table networking.user_roles is
  'PLATFORM role per auth user (operators, read-only across orgs). Missing row = user. Org staff live in networking.org_roles.';

alter table networking.user_roles enable row level security;

revoke all on networking.user_roles from anon;
grant select, insert, update, delete on networking.user_roles to authenticated;
grant all on networking.user_roles to service_role;

-- SECURITY DEFINER so policies can check the caller's role without recursive RLS.
-- search_path is pinned and every name is schema-qualified.
create or replace function networking.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from networking.user_roles ur
    where ur.user_id = (select auth.uid())
      and ur.role = 'admin'
  );
$$;

comment on function networking.is_admin() is
  'True when the current auth user is a PLATFORM admin (read-only across orgs). Use in SELECT policies.';

revoke all on function networking.is_admin() from public, anon;
grant execute on function networking.is_admin() to authenticated, service_role;

-- A user can read their own row; platform admins can read all rows.
create policy "user_roles_select_own_or_admin"
  on networking.user_roles for select
  to authenticated
  using (user_id = (select auth.uid()) or (select networking.is_admin()));

-- Only platform admins can write.
create policy "user_roles_insert_admin"
  on networking.user_roles for insert
  to authenticated
  with check ((select networking.is_admin()));

create policy "user_roles_update_admin"
  on networking.user_roles for update
  to authenticated
  using ((select networking.is_admin()))
  with check ((select networking.is_admin()));

create policy "user_roles_delete_admin"
  on networking.user_roles for delete
  to authenticated
  using ((select networking.is_admin()));
