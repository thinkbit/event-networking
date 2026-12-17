-- NET-08-5: sponsor lead reports.
--
-- A sponsor or exhibitor is a joined attendee whose attendee group is named Sponsor(s) or
-- Exhibitor(s) (any case): `_is_sponsor_group()` is the one place that rule lives.
-- A LEAD of a sponsor is a person they
--   * scanned: a contact the sponsor saved from the badge QR (contacts.source = 'qr'), or
--   * met: the other attendee of a meeting with the sponsor that was marked `held`.
-- Someone with a block either way is not a lead. The sponsor itself never appears.
--
-- Contact notes are private to the contact's owner (README "Data model"). A note reaches a lead
-- report ONLY when the sponsor chose to share it: contacts.note_shared (default false).
--   * The sponsor sets it on their own contact row (RLS: owner update; the guard trigger only
--     protects the identity columns, so note_shared is editable by the owner like the note).
--   * Changing the note text turns sharing off again (a new note was never agreed to be shared),
--     unless the same update sets note_shared explicitly. An empty note is never shared.
--
-- RPCs (SECURITY DEFINER, search_path = '', caller checked first):
--   sponsor_lead_summary(event)                      every sponsor of the event with lead counts.
--                                                    Any org role of the event's organization (NW003).
--   sponsor_leads(event, sponsor?, limit, offset)    one page of a sponsor's leads (name, title, company,
--                                                    how met, shared note) plus the total.
--                                                    Org role of the event, or the sponsor themselves
--                                                    (sponsor = null means "me").
--   export_sponsor_leads(event, sponsor?, limit, offset)  the same rows for the CSV; the page at offset 0
--                                                    writes one audit_log row. Owner/admin of the
--                                                    event's organization (like every export), or the
--                                                    sponsor themselves for their own leads.
-- Nobody else: another attendee asking for a sponsor's leads is NW003, an organizer asking for an
-- attendee who is not a sponsor of THIS event is 22023. Email addresses, badge codes and user ids
-- are never selected; chat messages are never touched.

alter table networking.contacts
  add column note_shared boolean not null default false;

comment on column networking.contacts.note_shared is
  'The owner chose to share this note with the organizers in their sponsor lead report. Default false; reset when the note text changes.';

create or replace function networking.contacts_share_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.note is null or pg_catalog.btrim(new.note) = '' then
    new.note_shared := false;
  elsif tg_op = 'UPDATE'
        and new.note is distinct from old.note
        and new.note_shared is not distinct from old.note_shared then
    new.note_shared := false;
  end if;
  return new;
end;
$$;

create trigger contacts_share_guard
  before insert or update on networking.contacts
  for each row execute function networking.contacts_share_guard();

revoke all on function networking.contacts_share_guard() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Internal helpers (prefix _: they take arbitrary attendees, so clients cannot call them)
-- ---------------------------------------------------------------------------------------------
create or replace function networking._is_sponsor_group(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.lower(pg_catalog.btrim(coalesce(p_name, ''))) in ('sponsor', 'sponsors', 'exhibitor', 'exhibitors');
$$;

comment on function networking._is_sponsor_group(text) is
  'True for an attendee group named Sponsor(s) or Exhibitor(s), any case. The single definition of "sponsor or exhibitor".';

create or replace function networking._sponsor_leads(p_event uuid, p_sponsor uuid)
returns table (
  lead_id uuid,
  name text,
  job_title text,
  company text,
  met_via text,
  shared_note text
)
language sql
stable
security definer
set search_path = ''
as $$
  with scanned as (
    select c.contact_attendee_id as lead_id
    from networking.contacts c
    where c.event_id = p_event and c.owner_attendee_id = p_sponsor and c.source = 'qr'
  ),
  met as (
    select case when m.attendee_a = p_sponsor then m.attendee_b else m.attendee_a end as lead_id
    from networking.meetings m
    where m.event_id = p_event and m.status = 'held' and p_sponsor in (m.attendee_a, m.attendee_b)
  ),
  hits as (
    select s.lead_id, true as is_scanned, false as is_met from scanned s
    union all
    select t.lead_id, false, true from met t
  ),
  grouped as (
    select f.lead_id, pg_catalog.bool_or(f.is_scanned) as is_scanned, pg_catalog.bool_or(f.is_met) as is_met
    from hits f
    group by f.lead_id
  )
  select
    a.id, a.name, a.job_title, a.company,
    case when g.is_scanned and g.is_met then 'both' when g.is_scanned then 'scanned' else 'meeting' end,
    case when c.note_shared and nullif(pg_catalog.btrim(c.note), '') is not null
         then pg_catalog.btrim(c.note) end
  from grouped g
  join networking.attendees a on a.event_id = p_event and a.id = g.lead_id
  left join networking.contacts c
    on c.event_id = p_event and c.owner_attendee_id = p_sponsor and c.contact_attendee_id = g.lead_id
  where a.id <> p_sponsor
    and a.status = 'joined'
    and not networking._is_blocked_between(p_sponsor, a.id)
  order by a.name, a.id;
$$;

comment on function networking._sponsor_leads(uuid, uuid) is
  'Internal: the leads of one sponsor (scanned or held meeting), with the note only when shared. No email, no badge code.';

-- Who may read the leads of which sponsor. Returns the sponsor attendee id to report on.
--   self (p_sponsor null or the caller''s own attendee row): the caller must be a sponsor themselves.
--   anyone else''s: an organizer of the event (p_export: owner or admin only).
create or replace function networking._sponsor_leads_access(p_event uuid, p_sponsor uuid, p_export boolean)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_org uuid;
  v_me uuid;
  v_target uuid;
  v_self boolean;
begin
  select e.org_id into v_org from networking.events e where e.id = p_event;
  if v_uid is null or not found then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  v_me := networking.my_attendee_id(p_event);
  v_self := p_sponsor is null or (v_me is not null and p_sponsor = v_me);

  if v_self then
    v_target := v_me;
    if v_target is null then
      raise exception 'not allowed' using errcode = 'NW003';
    end if;
  else
    if p_export then
      if not networking.has_org_role(v_org, array['owner', 'admin']) then
        raise exception 'not allowed' using errcode = 'NW003';
      end if;
    elsif not networking.can_manage_event(p_event) then
      raise exception 'not allowed' using errcode = 'NW003';
    end if;
    v_target := p_sponsor;
  end if;

  if not exists (
    select 1
    from networking.attendees a
    left join networking.attendee_groups g on g.event_id = a.event_id and g.id = a.group_id
    where a.event_id = p_event and a.id = v_target and a.status = 'joined'
      and networking._is_sponsor_group(g.name)
  ) then
    if v_self then
      raise exception 'not allowed' using errcode = 'NW003';
    end if;
    raise exception 'not a sponsor or exhibitor of this event' using errcode = '22023';
  end if;

  return v_target;
end;
$$;

revoke all on function networking._sponsor_leads(uuid, uuid) from public, anon, authenticated;
revoke all on function networking._sponsor_leads_access(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function networking._is_sponsor_group(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- RPCs for the app
-- ---------------------------------------------------------------------------------------------
create or replace function networking.sponsor_lead_summary(p_event uuid)
returns table (
  sponsor_id uuid,
  name text,
  company text,
  group_name text,
  leads bigint,
  scanned bigint,
  met bigint,
  shared_notes bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if (select auth.uid()) is null or not networking.can_manage_event(p_event) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  return query
  select
    a.id, a.name, a.company, g.name,
    pg_catalog.count(l.lead_id),
    pg_catalog.count(l.lead_id) filter (where l.met_via in ('scanned', 'both')),
    pg_catalog.count(l.lead_id) filter (where l.met_via in ('meeting', 'both')),
    pg_catalog.count(l.shared_note)
  from networking.attendees a
  join networking.attendee_groups g on g.event_id = a.event_id and g.id = a.group_id
  left join lateral networking._sponsor_leads(a.event_id, a.id) l on true
  where a.event_id = p_event and a.status = 'joined' and networking._is_sponsor_group(g.name)
  group by a.id, a.name, a.company, g.name
  order by a.name, a.id;
end;
$$;

create or replace function networking.sponsor_leads(
  p_event uuid,
  p_sponsor uuid default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  lead_id uuid,
  name text,
  job_title text,
  company text,
  met_via text,
  shared_note text,
  total bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_target uuid := networking._sponsor_leads_access(p_event, p_sponsor, false);
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 1000);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  return query
  select l.lead_id, l.name, l.job_title, l.company, l.met_via, l.shared_note,
         pg_catalog.count(*) over ()
  from networking._sponsor_leads(p_event, v_target) l
  order by l.name, l.lead_id
  limit v_limit offset v_offset;
end;
$$;

create or replace function networking.export_sponsor_leads(
  p_event uuid,
  p_sponsor uuid default null,
  p_limit integer default 1000,
  p_offset integer default 0
)
returns table (
  name text,
  job_title text,
  company text,
  met_via text,
  shared_note text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_target uuid := networking._sponsor_leads_access(p_event, p_sponsor, true);
  v_limit integer := least(greatest(coalesce(p_limit, 1000), 1), 1000);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_org uuid;
  v_rows bigint;
  v_notes bigint;
begin
  if v_offset = 0 then
    select e.org_id into v_org from networking.events e where e.id = p_event;
    select pg_catalog.count(*), pg_catalog.count(l.shared_note) into v_rows, v_notes
    from networking._sponsor_leads(p_event, v_target) l;
    insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, target_id, after)
    values (v_org, p_event, v_uid, 'export.sponsor_leads', 'attendees', v_target,
            pg_catalog.jsonb_build_object(
              'rows', v_rows,
              'shared_notes', v_notes,
              'by', case when v_target = networking.my_attendee_id(p_event) then 'sponsor' else 'organizer' end));
  end if;

  return query
  select l.name, l.job_title, l.company, l.met_via, l.shared_note
  from networking._sponsor_leads(p_event, v_target) l
  order by l.name, l.lead_id
  limit v_limit offset v_offset;
end;
$$;

comment on function networking.sponsor_lead_summary(uuid) is
  'Every sponsor/exhibitor of the event with how many leads they have (scanned, met, shared notes). Any org role of the event''s organization (NW003).';
comment on function networking.sponsor_leads(uuid, uuid, integer, integer) is
  'One page of a sponsor''s leads with the total. The caller is an org role of the event or the sponsor themselves (sponsor null = me); anyone else NW003, a non-sponsor target 22023. Notes only when shared; no email.';
comment on function networking.export_sponsor_leads(uuid, uuid, integer, integer) is
  'One page (max 1000) of the lead CSV: name, job title, company, how met, shared note; no email. Owner/admin of the event''s organization or the sponsor themselves (NW003 otherwise). The page at offset 0 writes the audit_log row export.sponsor_leads.';

revoke all on function networking.sponsor_lead_summary(uuid) from public, anon;
revoke all on function networking.sponsor_leads(uuid, uuid, integer, integer) from public, anon;
revoke all on function networking.export_sponsor_leads(uuid, uuid, integer, integer) from public, anon;
grant execute on function networking.sponsor_lead_summary(uuid) to authenticated;
grant execute on function networking.sponsor_leads(uuid, uuid, integer, integer) to authenticated;
grant execute on function networking.export_sponsor_leads(uuid, uuid, integer, integer) to authenticated;
