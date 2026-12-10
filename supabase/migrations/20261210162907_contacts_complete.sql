-- NET-07-2 Messaging & contacts: Complete (contacts, badge, vCard).
--
-- The `contacts` table, its RLS (every command: only the owner, `contacts_select_owner` etc.), the
-- guard trigger (only `note` can change) and save_contact_by_badge() already exist in the data
-- foundation. This migration adds what the screens need. No new tables, so no new policies.
--
--   1. my_badge_code(event): the caller's own badge code for their QR. The `attendees` table holds
--      emails and badge codes, so the app never reads it for this; the function answers only for the
--      caller's own joined row.
--   2. my_contacts(event): the caller's saved contacts with the profile details a contact card and a
--      vCard need (name, title, company, photo path, links), the caller's private note and where the
--      contact came from. SECURITY DEFINER because a contact saved by scanning a badge may be
--      `hidden` or `matches`-only in the directory (scanning in person overrides visibility), so a
--      join with attendee_directory would drop them. It returns rows only for the caller's own
--      contacts, never the email, user id, badge code or bio, and skips people who left the event or
--      who are blocked either way.
--   3. Contacts are added automatically when a meeting is held: a trigger on meetings (insert, or
--      status changing to 'held', e.g. mark_meeting_outcome) saves each attendee for the other with
--      source 'meeting'. Existing contacts and notes are kept; blocked or removed people are skipped.
--      Held meetings that already exist get their contacts too (one-time backfill below).

-- 1. my_badge_code ---------------------------------------------------------------------------------
create or replace function networking.my_badge_code(p_event uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select a.badge_code
  from networking.attendees a
  where a.event_id = p_event
    and a.user_id = (select auth.uid())
    and a.status = 'joined';
$$;

comment on function networking.my_badge_code(uuid) is
  'NET-07-2. The caller''s own badge code in an event (for their badge QR), or null when they have not joined it.';

-- 2. my_contacts -----------------------------------------------------------------------------------
create or replace function networking.my_contacts(p_event uuid)
returns table (
  contact_id uuid,
  attendee_id uuid,
  name text,
  company text,
  job_title text,
  photo_path text,
  links jsonb,
  note text,
  source text,
  saved_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := networking.my_attendee_id(p_event);
begin
  if v_me is null then
    return;
  end if;
  return query
    select c.id, a.id, a.name, a.company, a.job_title, a.photo_path, a.links, c.note, c.source, c.created_at
    from networking.contacts c
    join networking.attendees a on a.event_id = c.event_id and a.id = c.contact_attendee_id
    where c.event_id = p_event
      and c.owner_attendee_id = v_me
      and a.status = 'joined'
      and not networking._is_blocked_between(v_me, a.id)
    order by pg_catalog.lower(a.name), a.id;
end;
$$;

comment on function networking.my_contacts(uuid) is
  'NET-07-2. The caller''s saved contacts in an event with name, company, title, photo path, links, their private note and source (qr or meeting). Empty for anyone who has not joined. Never returns an email, badge code or user id.';

-- 3. Contacts from held meetings -------------------------------------------------------------------
create or replace function networking.meetings_add_contacts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'held'
     and (tg_op = 'INSERT' or old.status is distinct from 'held')
     and not networking._is_blocked_between(new.attendee_a, new.attendee_b)
     and (
       select pg_catalog.count(*) from networking.attendees a
       where a.id in (new.attendee_a, new.attendee_b) and a.status = 'joined'
     ) = 2 then
    insert into networking.contacts (event_id, owner_attendee_id, contact_attendee_id, source)
    values
      (new.event_id, new.attendee_a, new.attendee_b, 'meeting'),
      (new.event_id, new.attendee_b, new.attendee_a, 'meeting')
    on conflict (owner_attendee_id, contact_attendee_id) do nothing;
  end if;
  return new;
end;
$$;

create trigger meetings_add_contacts
  after insert or update of status on networking.meetings
  for each row execute function networking.meetings_add_contacts();

-- Held meetings that exist already.
insert into networking.contacts (event_id, owner_attendee_id, contact_attendee_id, source)
select m.event_id, p.owner_id, p.contact_id, 'meeting'
from networking.meetings m
cross join lateral (values (m.attendee_a, m.attendee_b), (m.attendee_b, m.attendee_a)) as p (owner_id, contact_id)
where m.status = 'held'
  and not networking._is_blocked_between(m.attendee_a, m.attendee_b)
  and not exists (
    select 1 from networking.attendees x
    where x.id in (m.attendee_a, m.attendee_b) and x.status <> 'joined'
  )
on conflict (owner_attendee_id, contact_attendee_id) do nothing;

-- A scan after a meeting still counts as a scan. ------------------------------------------------
-- A held meeting saves the pair as a 'meeting' contact (above) and a pair has one contact row. If the
-- caller then scans that person's badge, the row used to keep source 'meeting', so the scan was lost:
-- sponsor_leads counts a scan only for source 'qr' ("met, then scanned" was no longer 'both'). Scanning
-- now sets the source to 'qr' on conflict. Whether a meeting was held is read from networking.meetings
-- by sponsor_leads, so nothing else is lost. Same body as the data-foundation version otherwise:
-- the guard trigger only restricts `authenticated`/`anon`, and this function is SECURITY DEFINER.
create or replace function networking.save_contact_by_badge(code text, note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target networking.attendees%rowtype;
  v_me uuid;
  v_id uuid;
begin
  select * into v_target from networking.attendees a where a.badge_code = btrim(coalesce(code, ''));
  if not found or v_target.status <> 'joined' then
    raise exception 'unknown badge' using errcode = 'NW005';
  end if;

  v_me := networking.my_attendee_id(v_target.event_id);
  if v_me is null then
    raise exception 'unknown badge' using errcode = 'NW005';
  end if;
  if v_me = v_target.id or networking._is_blocked_between(v_me, v_target.id) then
    raise exception 'cannot save this contact' using errcode = 'NW003';
  end if;

  insert into networking.contacts (event_id, owner_attendee_id, contact_attendee_id, note, source)
  values (v_target.event_id, v_me, v_target.id, nullif(btrim(note), ''), 'qr')
  on conflict (owner_attendee_id, contact_attendee_id)
    do update set note = coalesce(excluded.note, networking.contacts.note),
                  source = 'qr'
  returning id into v_id;

  return v_id;
end;
$$;

comment on function networking.save_contact_by_badge(text, text) is
  'Caller saves the attendee whose badge_code was scanned as a contact (source qr; a contact that came from a held meeting becomes qr, keeping its note). Returns the contact id. Errors: NW003, NW005.';

-- Grants: signed-in users only; the trigger function is never called by clients. -----------------
revoke all on function networking.my_badge_code(uuid) from public, anon;
grant execute on function networking.my_badge_code(uuid) to authenticated, service_role;
revoke all on function networking.my_contacts(uuid) from public, anon;
grant execute on function networking.my_contacts(uuid) to authenticated, service_role;
revoke all on function networking.meetings_add_contacts() from public, anon, authenticated;
