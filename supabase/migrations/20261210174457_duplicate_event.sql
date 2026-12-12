-- NET-01-5 Events & organizers (Stretch): duplicate an event to start a new one.
--
-- duplicate_event() copies, in one transaction, an event's settings and set-up into a new DRAFT
-- event of the same organization:
--   * copied: name (the caller's name, or "<name> (copy)"), description, venue, time zone,
--     join mode, settings, tag categories, tags (not archived ones), attendee groups, group rules,
--     locations (with their reserved group mapped to the copied group) and meeting windows;
--   * dates: the caller gives the new start and end dates. Meeting windows move by the same number
--     of days as the start date and keep their local wall-clock times, length, slot length and
--     breaks. A window whose new day falls outside the new dates is left out (counted in
--     windows_skipped). The copy's slots are generated from its own windows (generate_slots);
--   * never copied: attendees and their tags, availability, meeting requests, meetings, messages,
--     contacts, reports, recommendation actions, outbox rows and the join code (the copy gets a
--     new one from the column default).
--
-- Owners and admins of the source event's org only: staff get NW003; unknown events and events of
-- other orgs answer NW005 (same answer, so the error does not reveal that an event exists).
-- No new table, so no new RLS. The copy is written as the function owner after the role check.

create or replace function networking.duplicate_event(
  source_event uuid,
  new_name text,
  new_slug text,
  new_starts_on date,
  new_ends_on date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_src networking.events%rowtype;
  v_found boolean;
  v_name text;
  v_slug text;
  v_try integer := 0;
  v_new uuid;
  v_shift integer;
  v_cat_map jsonb;
  v_group_map jsonb;
  v_window networking.meeting_windows%rowtype;
  v_day date;
  v_start timestamptz;
  v_offset interval;
  v_new_window uuid;
  v_counts jsonb;
  v_tag_categories integer;
  v_tags integer;
  v_groups integer;
  v_group_rules integer;
  v_locations integer;
  v_windows integer := 0;
  v_windows_skipped integer := 0;
  v_slots integer;
begin
  select * into v_src from networking.events e where e.id = source_event;
  v_found := found;
  if v_uid is null or not v_found or not networking.has_org_role(v_src.org_id, array['owner', 'admin']) then
    if v_uid is not null and v_found and networking.is_org_member(v_src.org_id) then
      raise exception 'only owners and admins duplicate events' using errcode = 'NW003';
    end if;
    raise exception 'event not found' using errcode = 'NW005';
  end if;

  if new_starts_on is null or new_ends_on is null then
    raise exception 'the new start and end dates are required' using errcode = '23514';
  end if;
  if new_ends_on < new_starts_on then
    raise exception 'the end date cannot be before the start date' using errcode = '23514';
  end if;

  v_name := pg_catalog.btrim(coalesce(new_name, ''));
  if v_name = '' then
    v_name := pg_catalog.left(pg_catalog.btrim(v_src.name), 193) || ' (copy)';
  end if;

  -- The event (new id, new join code from the column default, status draft).
  v_slug := new_slug;
  loop
    v_try := v_try + 1;
    begin
      insert into networking.events (org_id, name, slug, starts_on, ends_on, time_zone, venue, description, join_mode, settings)
      values (v_src.org_id, v_name, v_slug, new_starts_on, new_ends_on, v_src.time_zone, v_src.venue,
              v_src.description, v_src.join_mode, v_src.settings)
      returning id into v_new;
      exit;
    exception when unique_violation then
      -- Slug taken in this org (or, very rarely, a join code collision): retry with a suffix.
      if v_try >= 5 then
        raise;
      end if;
      v_slug := pg_catalog.rtrim(pg_catalog.left(new_slug, 56), '-') || '-'
        || pg_catalog.substr(pg_catalog.md5(pg_catalog.random()::text || pg_catalog.clock_timestamp()::text), 1, 6);
    end;
  end loop;

  -- Tag categories and tags (archived tags were retired from the source: they are not carried over).
  select coalesce(pg_catalog.jsonb_object_agg(c.id, gen_random_uuid()), '{}'::jsonb)
  into v_cat_map
  from networking.tag_categories c
  where c.event_id = source_event;

  insert into networking.tag_categories (id, event_id, name, sort_order)
  select (v_cat_map ->> c.id::text)::uuid, v_new, c.name, c.sort_order
  from networking.tag_categories c
  where c.event_id = source_event;
  get diagnostics v_tag_categories = row_count;

  insert into networking.tags (event_id, category_id, name, sort_order)
  select v_new, (v_cat_map ->> t.category_id::text)::uuid, t.name, t.sort_order
  from networking.tags t
  where t.event_id = source_event and t.archived_at is null;
  get diagnostics v_tags = row_count;

  -- Attendee groups, group rules and locations (reserved group mapped to the copied group).
  select coalesce(pg_catalog.jsonb_object_agg(g.id, gen_random_uuid()), '{}'::jsonb)
  into v_group_map
  from networking.attendee_groups g
  where g.event_id = source_event;

  insert into networking.attendee_groups (id, event_id, name, sort_order)
  select (v_group_map ->> g.id::text)::uuid, v_new, g.name, g.sort_order
  from networking.attendee_groups g
  where g.event_id = source_event;
  get diagnostics v_groups = row_count;

  insert into networking.group_rules (event_id, from_group_id, to_group_id)
  select v_new, (v_group_map ->> r.from_group_id::text)::uuid, (v_group_map ->> r.to_group_id::text)::uuid
  from networking.group_rules r
  where r.event_id = source_event;
  get diagnostics v_group_rules = row_count;

  insert into networking.locations (event_id, name, reserved_group_id, active, sort_order)
  select v_new, l.name, (v_group_map ->> l.reserved_group_id::text)::uuid, l.active, l.sort_order
  from networking.locations l
  where l.event_id = source_event;
  get diagnostics v_locations = row_count;

  -- Meeting windows: same shift as the start date, same local times; then their own slots.
  v_shift := new_starts_on - v_src.starts_on;
  for v_window in
    select * from networking.meeting_windows w where w.event_id = source_event order by w.start_at
  loop
    v_day := v_window.day + v_shift;
    if v_day < new_starts_on or v_day > new_ends_on then
      v_windows_skipped := v_windows_skipped + 1;
      continue;
    end if;

    v_start := (v_day + (v_window.start_at at time zone v_src.time_zone)::time) at time zone v_src.time_zone;
    v_offset := v_start - v_window.start_at;

    insert into networking.meeting_windows (event_id, day, start_at, end_at, slot_minutes, breaks)
    values (
      v_new,
      v_day,
      v_start,
      v_start + (v_window.end_at - v_window.start_at),
      v_window.slot_minutes,
      coalesce(
        (
          select pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'start_at', (b.value ->> 'start_at')::timestamptz + v_offset,
              'end_at', (b.value ->> 'end_at')::timestamptz + v_offset
            )
            order by b.ordinality
          )
          from pg_catalog.jsonb_array_elements(v_window.breaks) with ordinality as b (value, ordinality)
        ),
        '[]'::jsonb
      )
    )
    returning id into v_new_window;

    perform networking.generate_slots(v_new_window);
    v_windows := v_windows + 1;
  end loop;

  select count(*) into v_slots from networking.slots s where s.event_id = v_new;

  v_counts := pg_catalog.jsonb_build_object(
    'event_id', v_new,
    'tag_categories', v_tag_categories,
    'tags', v_tags,
    'groups', v_groups,
    'group_rules', v_group_rules,
    'locations', v_locations,
    'windows', v_windows,
    'windows_skipped', v_windows_skipped,
    'slots', v_slots
  );

  insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, target_id, before, after)
  values (v_src.org_id, v_new, v_uid, 'event.duplicated', 'events', v_new,
          pg_catalog.jsonb_build_object('source_event_id', source_event), v_counts);

  return v_counts;
end;
$$;

comment on function networking.duplicate_event(uuid, text, text, date, date) is
  'Owners/admins: copies an event''s settings, tag categories, tags, groups, group rules, locations and meeting windows (shifted to the new dates, slots regenerated) into a new draft event with a new join code. No attendees, requests, meetings, messages or contacts. Returns {event_id, tag_categories, tags, groups, group_rules, locations, windows, windows_skipped, slots}. Errors: NW003 (staff), NW005 (unknown event or another org), 23514 (dates).';

revoke all on function networking.duplicate_event(uuid, text, text, date, date) from public, anon;
grant execute on function networking.duplicate_event(uuid, text, text, date, date) to authenticated;
