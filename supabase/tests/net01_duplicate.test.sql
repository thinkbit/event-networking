-- NET-01-5: duplicate_event() copies an event's set-up into a new draft (name with "(copy)",
-- description, venue, time zone, tag categories, tags, groups, group rules, locations, meeting
-- windows shifted to the new dates with their own slots) and leaves out everything about people
-- (attendees, requests, meetings, messages, contacts, ...). Only owners and admins may call it.
-- Runs after rls_test.sql; uses its tests.* helpers. Every block rolls back.
--   org 1 = a...01 (owner b...01, staff b...02), org 2 = a...02 (owner b...03)
--   event 1 = e...01 (org 1, open, 10-11 Dec 2026, Asia/Manila): 2 tag categories, 10 tags,
--   4 groups, 8 group rules, 5 locations (one reserved for Sponsor), 2 windows, 17 slots

\set ON_ERROR_STOP 1
\set QUIET 1

-- ------------------------------------------------------------------------------------------
-- Owner duplicates event 1 one year later: what is copied.
-- ------------------------------------------------------------------------------------------
begin;
-- One archived tag on the source: archived tags are not carried over.
update networking.tags set archived_at = now()
where id = (select id from networking.tags where event_id = 'e0000000-0000-4000-8000-000000000001' order by name limit 1);
update networking.events set settings = '{"sample_setting": true}' where id = 'e0000000-0000-4000-8000-000000000001';

select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner
select set_config('test.copy',
  networking.duplicate_event('e0000000-0000-4000-8000-000000000001', null, 'sample-business-expo-2027', '2027-12-10', '2027-12-11')::text,
  true);
reset role;

create temporary table copy_info on commit drop as
select (current_setting('test.copy')::jsonb ->> 'event_id')::uuid as new_id,
       current_setting('test.copy')::jsonb as result,
       'e0000000-0000-4000-8000-000000000001'::uuid as src_id;

select tests.ok((select new_id from copy_info) <> (select src_id from copy_info), 'the copy is a new event');
select tests.ok(
  (select e.name = s.name || ' (copy)' from networking.events e, networking.events s, copy_info c where e.id = c.new_id and s.id = c.src_id),
  'a blank name becomes "<name> (copy)"');
select tests.ok(
  (select e.org_id = s.org_id and e.description is not distinct from s.description and e.venue is not distinct from s.venue
          and e.time_zone = s.time_zone and e.join_mode = s.join_mode and e.settings = s.settings
   from networking.events e, networking.events s, copy_info c where e.id = c.new_id and s.id = c.src_id),
  'description, venue, time zone, join mode and settings are copied, in the same org');
select tests.ok((select e.status = 'draft' from networking.events e join copy_info c on e.id = c.new_id), 'the copy is a draft');
select tests.ok(
  (select e.join_code <> s.join_code and e.join_code ~ '^[A-Z0-9]{6,12}$' from networking.events e, networking.events s, copy_info c where e.id = c.new_id and s.id = c.src_id),
  'the copy has its own new join code');
select tests.ok(
  (select e.starts_on = '2027-12-10' and e.ends_on = '2027-12-11' and e.slug = 'sample-business-expo-2027' from networking.events e join copy_info c on e.id = c.new_id),
  'the copy has the dates and slug given');

select tests.ok((select count(*) from networking.tag_categories t join copy_info c on t.event_id = c.new_id) = 2, 'tag categories are copied (2)');
select tests.ok(
  (select array_agg(name order by name) from networking.tag_categories t join copy_info c on t.event_id = c.new_id)
  = (select array_agg(name order by name) from networking.tag_categories t join copy_info c on t.event_id = c.src_id),
  'tag category names are the same');
select tests.ok((select count(*) from networking.tags t join copy_info c on t.event_id = c.new_id) = 9, 'tags are copied except the archived one (9 of 10)');
select tests.ok(
  (select bool_and(nc.name = sc.name)
   from networking.tags nt
   join copy_info c on nt.event_id = c.new_id
   join networking.tag_categories nc on nc.id = nt.category_id
   join networking.tags st on st.event_id = c.src_id and st.name = nt.name
   join networking.tag_categories sc on sc.id = st.category_id),
  'each copied tag sits in the copied category of the same name');
select tests.ok(
  (select count(*) from networking.tags t join networking.tag_categories tc on tc.id = t.category_id join copy_info c on t.event_id = c.new_id where tc.event_id <> c.new_id) = 0,
  'copied tags never point at the source categories');
select tests.ok((select count(*) from networking.tags t join copy_info c on t.event_id = c.new_id where t.archived_at is not null) = 0,
  'no archived tags in the copy');

select tests.ok((select count(*) from networking.attendee_groups g join copy_info c on g.event_id = c.new_id) = 4, 'attendee groups are copied (4)');
select tests.ok((select count(*) from networking.group_rules r join copy_info c on r.event_id = c.new_id) = 8, 'group rules are copied (8)');
select tests.ok(
  (select array_agg(fg.name || '>' || tg.name order by fg.name, tg.name)
   from networking.group_rules r join copy_info c on r.event_id = c.new_id
   join networking.attendee_groups fg on fg.id = r.from_group_id
   join networking.attendee_groups tg on tg.id = r.to_group_id)
  = (select array_agg(fg.name || '>' || tg.name order by fg.name, tg.name)
     from networking.group_rules r join copy_info c on r.event_id = c.src_id
     join networking.attendee_groups fg on fg.id = r.from_group_id
     join networking.attendee_groups tg on tg.id = r.to_group_id),
  'group rules connect the copied groups the same way');

select tests.ok((select count(*) from networking.locations l join copy_info c on l.event_id = c.new_id) = 5, 'locations are copied (5)');
select tests.ok(
  (select g.name = 'Sponsor' and g.event_id = c.new_id
   from networking.locations l join copy_info c on l.event_id = c.new_id
   join networking.attendee_groups g on g.id = l.reserved_group_id
   where l.name = 'Sponsor Booth A'),
  'a reserved location is reserved for the copied group');
select tests.ok(
  (select array_agg(l.name || ':' || l.active || ':' || l.sort_order order by l.sort_order) from networking.locations l join copy_info c on l.event_id = c.new_id)
  = (select array_agg(l.name || ':' || l.active || ':' || l.sort_order order by l.sort_order) from networking.locations l join copy_info c on l.event_id = c.src_id),
  'location names, active flags and order are copied');

select tests.ok((select count(*) from networking.meeting_windows w join copy_info c on w.event_id = c.new_id) = 2, 'meeting windows are copied (2)');
select tests.ok(
  (select array_agg(w.day::text || ' ' || to_char(w.start_at at time zone 'Asia/Manila', 'HH24:MI') || '-' || to_char(w.end_at at time zone 'Asia/Manila', 'HH24:MI') || '/' || w.slot_minutes order by w.start_at)
   from networking.meeting_windows w join copy_info c on w.event_id = c.new_id)
  = array['2027-12-10 09:00-12:00/15', '2027-12-11 13:00-15:00/20'],
  'windows move by the start-date shift and keep their local times and slot length');
select tests.ok(
  (select w.breaks -> 0 ->> 'start_at' is not null
          and (w.breaks -> 0 ->> 'start_at')::timestamptz = '2027-12-10 10:30+08'
          and (w.breaks -> 0 ->> 'end_at')::timestamptz = '2027-12-10 10:45+08'
   from networking.meeting_windows w join copy_info c on w.event_id = c.new_id where w.day = '2027-12-10'),
  'breaks move with their window');
select tests.ok((select count(*) from networking.slots s join copy_info c on s.event_id = c.new_id) = 17, 'the copy has 17 slots, generated from its own windows');
select tests.ok(
  (select count(*) from networking.slots s join copy_info c on s.event_id = c.new_id
   join networking.meeting_windows w on w.id = s.window_id where w.event_id <> c.new_id) = 0,
  'every slot of the copy belongs to a window of the copy');
select tests.ok((select count(*) from networking.slots s join copy_info c on s.event_id = c.new_id where s.starts_at < '2027-01-01') = 0,
  'no slot of the copy is on the old dates');
select tests.ok(
  (select result = jsonb_build_object('event_id', new_id, 'tag_categories', 2, 'tags', 9, 'groups', 4, 'group_rules', 8,
                                      'locations', 5, 'windows', 2, 'windows_skipped', 0, 'slots', 17) from copy_info),
  'the result counts what was copied');

-- What is left out.
select tests.ok((select count(*) from networking.attendees a join copy_info c on a.event_id = c.new_id) = 0, 'no attendees are copied');
select tests.ok((select count(*) from networking.attendee_tags a join copy_info c on a.event_id = c.new_id) = 0, 'no attendee tags are copied');
select tests.ok((select count(*) from networking.availability_blocks a join copy_info c on a.event_id = c.new_id) = 0, 'no availability blocks are copied');
select tests.ok((select count(*) from networking.meeting_requests r join copy_info c on r.event_id = c.new_id) = 0, 'no meeting requests are copied');
select tests.ok((select count(*) from networking.meetings m join copy_info c on m.event_id = c.new_id) = 0, 'no meetings are copied');
select tests.ok((select count(*) from networking.meeting_participants m join copy_info c on m.event_id = c.new_id) = 0, 'no meeting participants are copied');
select tests.ok((select count(*) from networking.messages m join copy_info c on m.event_id = c.new_id) = 0, 'no messages are copied');
select tests.ok((select count(*) from networking.contacts m join copy_info c on m.event_id = c.new_id) = 0, 'no contacts are copied');
select tests.ok((select count(*) from networking.attendee_blocks m join copy_info c on m.event_id = c.new_id) = 0, 'no blocks are copied');
select tests.ok((select count(*) from networking.attendee_reports m join copy_info c on m.event_id = c.new_id) = 0, 'no reports are copied');
select tests.ok((select count(*) from networking.recommendation_actions m join copy_info c on m.event_id = c.new_id) = 0, 'no recommendation actions are copied');
select tests.ok((select count(*) from networking.meeting_feedback m join copy_info c on m.event_id = c.new_id) = 0, 'no meeting feedback is copied');
select tests.ok((select count(*) from networking.outbox m join copy_info c on m.event_id = c.new_id) = 0, 'no outbox rows (invites) are queued for the copy');

-- The source is untouched and the action is audited.
select tests.ok(
  (select count(*) from networking.attendees where event_id = 'e0000000-0000-4000-8000-000000000001') = 12
  and (select count(*) from networking.slots where event_id = 'e0000000-0000-4000-8000-000000000001') = 17
  and (select status from networking.events where id = 'e0000000-0000-4000-8000-000000000001') = 'open'
  and (select join_code from networking.events where id = 'e0000000-0000-4000-8000-000000000001') = 'EXPO2026',
  'the source event keeps its attendees, slots, status and join code');
select tests.ok(
  (select count(*) from networking.audit_log a join copy_info c on a.event_id = c.new_id
   where a.action = 'event.duplicated' and a.actor_id = 'b0000000-0000-4000-8000-000000000001'
     and a.before ->> 'source_event_id' = 'e0000000-0000-4000-8000-000000000001') = 1,
  'duplicating is written to the audit log');
rollback;

-- ------------------------------------------------------------------------------------------
-- Name, slug and dates.
-- ------------------------------------------------------------------------------------------
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select set_config('test.a', networking.duplicate_event('e0000000-0000-4000-8000-000000000001', '  Sample Expo 2027  ', 'sample-expo-2027', '2027-03-01', '2027-03-02')::text, true);
select set_config('test.b', networking.duplicate_event('e0000000-0000-4000-8000-000000000001', 'Sample Expo 2027', 'sample-expo-2027', '2027-03-01', '2027-03-01')::text, true);
-- One-day copy: the day-2 window falls outside the new dates.
select tests.ok((current_setting('test.b')::jsonb ->> 'windows')::int = 1 and (current_setting('test.b')::jsonb ->> 'windows_skipped')::int = 1,
  'a window whose shifted day is outside the new dates is left out and counted');
select tests.ok((current_setting('test.b')::jsonb ->> 'slots')::int = 11, 'only the kept window gets slots (11)');
reset role;
select tests.ok((select name from networking.events where id = (current_setting('test.a')::jsonb ->> 'event_id')::uuid) = 'Sample Expo 2027',
  'a given name is used as typed (trimmed)');
select tests.ok(
  (select slug from networking.events where id = (current_setting('test.b')::jsonb ->> 'event_id')::uuid) ~ '^sample-expo-2027-[0-9a-f]{6}$',
  'a taken slug gets a short suffix instead of failing');
select tests.ok(
  (select min(w.day) = '2027-03-01' from networking.meeting_windows w where w.event_id = (current_setting('test.a')::jsonb ->> 'event_id')::uuid),
  'windows follow a shift to earlier or later dates (Dec 2026 -> Mar 2027)');
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$select networking.duplicate_event('e0000000-0000-4000-8000-000000000001', 'Sample Bad Dates', 'sample-bad-dates', '2027-03-05', '2027-03-01')$$,
  '23514', 'an end date before the start date is refused');
select tests.throws($$select networking.duplicate_event('e0000000-0000-4000-8000-000000000001', 'Sample No Dates', 'sample-no-dates', null, null)$$,
  '23514', 'blank dates are refused');
rollback;

-- ------------------------------------------------------------------------------------------
-- Who may duplicate: owners and admins of the source event's org only.
-- ------------------------------------------------------------------------------------------
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
select tests.throws($$select networking.duplicate_event('e0000000-0000-4000-8000-000000000001', null, 'sample-staff-copy', '2027-01-01', '2027-01-02')$$,
  'NW003', 'staff cannot duplicate an event (NW003)');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.throws($$select networking.duplicate_event('e0000000-0000-4000-8000-000000000001', null, 'sample-other-org', '2027-01-01', '2027-01-02')$$,
  'NW005', 'an owner of another org gets not-found (NW005)');
select tests.throws($$select networking.duplicate_event('e0000000-0000-4000-8000-0000000000ff', null, 'sample-unknown', '2027-01-01', '2027-01-02')$$,
  'NW005', 'an unknown event gets the same not-found (NW005)');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee of event 1
select tests.throws($$select networking.duplicate_event('e0000000-0000-4000-8000-000000000001', null, 'sample-attendee', '2027-01-01', '2027-01-02')$$,
  'NW005', 'an attendee cannot duplicate the event');
select tests.login_anon();
select tests.throws($$select networking.duplicate_event('e0000000-0000-4000-8000-000000000001', null, 'sample-anon', '2027-01-01', '2027-01-02')$$,
  '42501', 'anonymous callers cannot call duplicate_event');
reset role;
select tests.ok((select count(*) from networking.events where slug in ('sample-staff-copy', 'sample-other-org', 'sample-unknown', 'sample-attendee', 'sample-anon')) = 0,
  'no event was created by the refused calls');
rollback;

-- Admin of the org may duplicate (promote staff to admin inside the transaction).
begin;
update networking.org_roles set role = 'admin'
where org_id = 'a0000000-0000-4000-8000-000000000001' and profile_id = 'b0000000-0000-4000-8000-000000000002';
select tests.login('b0000000-0000-4000-8000-000000000002');
select tests.ok(
  (networking.duplicate_event('e0000000-0000-4000-8000-000000000001', null, 'sample-admin-copy', '2027-01-04', '2027-01-05') ->> 'event_id') is not null,
  'an admin can duplicate an event');
rollback;
