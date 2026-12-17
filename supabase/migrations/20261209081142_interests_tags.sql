-- NET-03-1 Interests & intents (Core): tag archiving, event-wide unique tag names and the
-- tag-picking rules for attendee_tags.
--
--   * tags.archived_at: archived tags stay on the profiles that already have them, but nobody can
--     pick them again (NW009).
--   * Tag names are unique within the event (was: within the category). Category names already
--     were. Names are trimmed and inner whitespace collapsed before the unique check.
--   * attendee_tags rules (trigger, so they hold for every writer, RPC or direct insert):
--       - a tag cannot be both an offer and a seek of the same attendee (NW011);
--       - at most 10 tags per kind per attendee (NW010);
--       - archived tags cannot be picked (NW009).
--   * set_my_tags(): replaces the caller's interests/offers/seeks in one transaction.

-- ---------------------------------------------------------------------------------------------
-- tags.archived_at
-- ---------------------------------------------------------------------------------------------
alter table networking.tags add column archived_at timestamptz;

comment on column networking.tags.archived_at is
  'Set when an organizer archives the tag. Archived tags stay on existing profiles but cannot be picked again.';

-- ---------------------------------------------------------------------------------------------
-- Names: normalize, then unique within the event
-- ---------------------------------------------------------------------------------------------
create or replace function networking.tag_names_normalize()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.name := pg_catalog.btrim(pg_catalog.regexp_replace(new.name, '\s+', ' ', 'g'));
  return new;
end;
$$;

create trigger tag_categories_normalize_name
  before insert or update of name on networking.tag_categories
  for each row execute function networking.tag_names_normalize();

create trigger tags_normalize_name
  before insert or update of name on networking.tags
  for each row execute function networking.tag_names_normalize();

drop index networking.tags_category_name_key;
create unique index tags_event_name_key on networking.tags (event_id, lower(name));

-- ---------------------------------------------------------------------------------------------
-- attendee_tags: picking rules
-- ---------------------------------------------------------------------------------------------
-- SECURITY DEFINER so the checks see (and lock) the attendee's rows whoever inserts. The lock on
-- the attendee row serializes concurrent picks of one attendee, so the limit and the offer/seek
-- rule cannot be raced.
create or replace function networking.attendee_tags_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_archived timestamptz;
  v_count integer;
begin
  if tg_op = 'UPDATE'
     and (new.attendee_id, new.tag_id, new.kind) is not distinct from (old.attendee_id, old.tag_id, old.kind) then
    return new;
  end if;

  perform 1 from networking.attendees a where a.id = new.attendee_id for update;

  select t.archived_at into v_archived
  from networking.tags t
  where t.id = new.tag_id and t.event_id = new.event_id;

  if not found then
    raise exception 'unknown tag' using errcode = 'NW005';
  end if;
  if v_archived is not null then
    raise exception 'this tag is archived and cannot be picked' using errcode = 'NW009';
  end if;

  if new.kind in ('offer', 'seek') and exists (
    select 1 from networking.attendee_tags x
    where x.attendee_id = new.attendee_id
      and x.tag_id = new.tag_id
      and x.kind = case new.kind when 'offer' then 'seek' else 'offer' end
  ) then
    raise exception 'a tag cannot be both an offer and a seek' using errcode = 'NW011';
  end if;

  select pg_catalog.count(*) into v_count
  from networking.attendee_tags x
  where x.attendee_id = new.attendee_id
    and x.kind = new.kind
    and not (tg_op = 'UPDATE' and x.attendee_id = old.attendee_id and x.tag_id = old.tag_id and x.kind = old.kind);

  if v_count >= 10 then
    raise exception 'at most 10 tags per kind' using errcode = 'NW010';
  end if;

  return new;
end;
$$;

create trigger attendee_tags_rules
  before insert or update on networking.attendee_tags
  for each row execute function networking.attendee_tags_rules();

-- ---------------------------------------------------------------------------------------------
-- set_my_tags(event, interests, offers, seeks): replace the caller's tags in one transaction.
-- Tags the caller already has are kept as they are (so archived ones stay); removed ones are
-- deleted first, then new ones are inserted through the rules trigger above.
-- ---------------------------------------------------------------------------------------------
create or replace function networking.set_my_tags(
  event uuid,
  interest_ids uuid[],
  offer_ids uuid[],
  seek_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attendee uuid;
begin
  v_attendee := networking.my_attendee_id(event);
  if v_attendee is null then
    raise exception 'join the event to pick tags' using errcode = 'NW003';
  end if;

  interest_ids := coalesce(interest_ids, '{}');
  offer_ids := coalesce(offer_ids, '{}');
  seek_ids := coalesce(seek_ids, '{}');

  if pg_catalog.array_position(interest_ids, null) is not null
     or pg_catalog.array_position(offer_ids, null) is not null
     or pg_catalog.array_position(seek_ids, null) is not null then
    raise exception 'tag ids cannot be null' using errcode = '22004';
  end if;

  perform 1 from networking.attendees a where a.id = v_attendee for update;

  if exists (
    select 1
    from pg_catalog.unnest(interest_ids || offer_ids || seek_ids) as u (tag_id)
    where not exists (select 1 from networking.tags t where t.id = u.tag_id and t.event_id = event)
  ) then
    raise exception 'unknown tag' using errcode = 'NW005';
  end if;

  delete from networking.attendee_tags x
  where x.attendee_id = v_attendee
    and not (
      (x.kind = 'interest' and x.tag_id = any (interest_ids))
      or (x.kind = 'offer' and x.tag_id = any (offer_ids))
      or (x.kind = 'seek' and x.tag_id = any (seek_ids))
    );

  insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind)
  select distinct event, v_attendee, s.tag_id, s.kind
  from (
    select pg_catalog.unnest(interest_ids) as tag_id, 'interest'::text as kind
    union all
    select pg_catalog.unnest(offer_ids), 'offer'
    union all
    select pg_catalog.unnest(seek_ids), 'seek'
  ) as s
  -- Skip rows the caller already has: BEFORE INSERT triggers run before ON CONFLICT is checked,
  -- so re-inserting a kept (possibly archived) tag would otherwise be rejected.
  where not exists (
    select 1 from networking.attendee_tags x
    where x.attendee_id = v_attendee and x.tag_id = s.tag_id and x.kind = s.kind
  );
end;
$$;

comment on function networking.set_my_tags(uuid, uuid[], uuid[], uuid[]) is
  'Replaces the caller''s interests, offers and seeks in the event. Errors NW003, NW005, NW009, NW010, NW011.';

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke all on function networking.tag_names_normalize() from public, anon, authenticated;
revoke all on function networking.attendee_tags_rules() from public, anon, authenticated;

revoke all on function networking.set_my_tags(uuid, uuid[], uuid[], uuid[]) from public, anon;
grant execute on function networking.set_my_tags(uuid, uuid[], uuid[], uuid[]) to authenticated, service_role;
