-- NET-07-5 Messaging & contacts: Stretch. Meeting feedback and "did the meeting happen?".
--
-- The `meeting_feedback` table (one row per attendee per meeting: useful, happened, note) exists
-- since the data foundation, with RLS that is too loose for this feature: organizers and platform
-- admins could read every row (notes included) and any participant could write at any time. This
-- migration makes the rules of the feature true in the database:
--
--   1. Only the attendee who gave feedback reads it. No organizer and no platform admin policy: raw
--      rows are private. Nobody writes the table directly (no insert/update/delete policy, and the
--      privileges are revoked); the two RPCs below are the only way in.
--   2. save_meeting_feedback(meeting, useful, note): the caller rates THEIR OWN side of a meeting
--      (useful or not, optional note up to 1,000 characters). Only after the meeting's slot ended,
--      only for a meeting that was not cancelled, only for its two attendees. Saving again replaces
--      the caller's rating.
--   3. set_meeting_happened(meeting, happened): either attendee says whether the meeting happened.
--      The answer is kept on the caller's own feedback row and sets the meeting's status (held or
--      no_show, what the dashboard, contacts and sponsor leads read):
--        - held when anyone says it happened, no_show when answers exist and nobody says it did;
--        - an organizer's mark (mark_meeting_outcome) is not overwritten: attendee answers move the
--          status only while it is still `scheduled` or still equals what the attendees' previous
--          answers meant. A change of status is audited (meeting.held / meeting.no_show).
--   4. meeting_outcome_summary(event): organizers only, aggregate: meetings that ended, held,
--      no-show, not marked yet, and how many ratings were useful. The useful / not useful split is
--      withheld (null) until at least 3 ratings exist, so a figure can never be one person's answer.
--      Notes are never aggregated or shown to organizers.
--
--   5. export_feedback(event, limit, offset) (NET-08-3, owner/admin CSV, audited) used to return each
--      rating with the rater's name and email and the free-text note, which went around the policy
--      above. It now returns AGGREGATES only: one row per event day with meeting counts and the
--      number of ratings. No rater, no note, no useful / not useful split (the split is only on the
--      dashboard, as a total, so a small day cannot be worked out by subtraction).
--
-- New error: NW016 = the meeting has not ended yet.

-- 1. RLS: own rows only, writes only through the RPCs ----------------------------------------------
drop policy "meeting_feedback_select_own_or_managers" on networking.meeting_feedback;
drop policy "meeting_feedback_insert_participant" on networking.meeting_feedback;
drop policy "meeting_feedback_update_own" on networking.meeting_feedback;

create policy "meeting_feedback_select_own" on networking.meeting_feedback for select to authenticated
  using (networking.is_my_attendee(attendee_id));

revoke insert, update, delete on networking.meeting_feedback from authenticated;

comment on table networking.meeting_feedback is
  'Per attendee per meeting: useful, happened, note. Private to the attendee who gave it (organizers see only meeting_outcome_summary()). Written only by save_meeting_feedback() and set_meeting_happened().';

-- 2. Internal helpers (never called by clients) --------------------------------------------------------
-- The caller's side of a meeting they may give feedback on, locking the meeting row. Every "not
-- yours" case answers NW003 (unknown, foreign, not joined), so nothing leaks about other meetings.
create or replace function networking._feedback_target(p_meeting uuid)
returns table (o_event uuid, o_attendee uuid, o_status text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_event uuid;
  v_a uuid;
  v_b uuid;
  v_status text;
  v_ends timestamptz;
  v_me uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  select m.event_id, m.attendee_a, m.attendee_b, m.status, s.ends_at
    into v_event, v_a, v_b, v_status, v_ends
  from networking.meetings m
  join networking.slots s on s.event_id = m.event_id and s.id = m.slot_id
  where m.id = p_meeting
  for update of m;

  if not found then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  v_me := networking.my_attendee_id(v_event);
  if v_me is null or v_me not in (v_a, v_b) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;
  if v_status = 'cancelled' then
    raise exception 'a cancelled meeting has no feedback' using errcode = 'NW004';
  end if;
  if v_ends > pg_catalog.now() then
    raise exception 'the meeting has not ended yet' using errcode = 'NW016';
  end if;

  o_event := v_event;
  o_attendee := v_me;
  o_status := v_status;
  return next;
end;
$$;

-- What the attendees' own answers say about a meeting: held if anyone says it happened, no_show if
-- answers exist and nobody does, null if nobody answered. Mirrored by answeredOutcome() in
-- src/lib/domain/meeting-feedback.ts.
create or replace function networking._meeting_answered_outcome(p_meeting uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when pg_catalog.bool_or(f.happened is true) then 'held'
    when pg_catalog.bool_or(f.happened is false) then 'no_show'
  end
  from networking.meeting_feedback f
  where f.meeting_id = p_meeting;
$$;

-- 3. save_meeting_feedback -------------------------------------------------------------------------
create or replace function networking.save_meeting_feedback(p_meeting uuid, p_useful boolean, p_note text default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_t record;
  v_note text;
  v_id uuid;
begin
  select * into v_t from networking._feedback_target(p_meeting);

  if p_useful is null then
    raise exception 'say whether the meeting was useful' using errcode = '22023';
  end if;

  v_note := nullif(pg_catalog.btrim(pg_catalog.replace(coalesce(p_note, ''), E'\r\n', E'\n'), E' \t\n\r'), '');
  if v_note is not null and pg_catalog.char_length(v_note) > 1000 then
    raise exception 'the note is longer than 1,000 characters' using errcode = '23514';
  end if;

  insert into networking.meeting_feedback (event_id, meeting_id, attendee_id, useful, note)
  values (v_t.o_event, p_meeting, v_t.o_attendee, p_useful, v_note)
  on conflict (meeting_id, attendee_id)
    do update set useful = excluded.useful, note = excluded.note
  returning id into v_id;

  return v_id;
end;
$$;

comment on function networking.save_meeting_feedback(uuid, boolean, text) is
  'The caller rates their side of a finished meeting: useful or not, optional note (1,000 characters). NW003 not yours / not signed in, NW004 cancelled, NW016 not ended yet, 22023 no rating, 23514 note too long. Saving again replaces the rating. Returns the feedback id.';

-- 4. set_meeting_happened --------------------------------------------------------------------------
create or replace function networking.set_meeting_happened(p_meeting uuid, p_happened boolean)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_t record;
  v_before text;
  v_after text;
  v_org uuid;
  v_status text;
begin
  select * into v_t from networking._feedback_target(p_meeting);

  if p_happened is null then
    raise exception 'say whether the meeting happened' using errcode = '22023';
  end if;

  v_before := networking._meeting_answered_outcome(p_meeting);

  insert into networking.meeting_feedback (event_id, meeting_id, attendee_id, happened)
  values (v_t.o_event, p_meeting, v_t.o_attendee, p_happened)
  on conflict (meeting_id, attendee_id)
    do update set happened = excluded.happened;

  v_after := networking._meeting_answered_outcome(p_meeting);
  v_status := v_t.o_status;

  -- An organizer's mark stands: only move a meeting that is still scheduled, or whose status is
  -- still what the attendees' earlier answers meant.
  if (v_status = 'scheduled' or v_status = v_before) and v_after is distinct from v_status then
    -- The meetings guard trigger lets this through on purpose: the function is SECURITY DEFINER, so
    -- current_user is the table owner, not the attendee (who may only cancel a meeting directly).
    update networking.meetings set status = v_after where id = p_meeting;

    select e.org_id into v_org from networking.events e where e.id = v_t.o_event;
    insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, target_id, before, after)
    values (
      v_org, v_t.o_event, (select auth.uid()), 'meeting.' || v_after, 'meetings', p_meeting,
      pg_catalog.jsonb_build_object('status', v_status),
      pg_catalog.jsonb_build_object('status', v_after, 'source', 'attendee')
    );
    v_status := v_after;
  end if;

  return v_status;
end;
$$;

comment on function networking.set_meeting_happened(uuid, boolean) is
  'Either attendee says whether a finished meeting happened. Held if anyone says it did, no_show otherwise; an organizer''s mark is not overwritten. Same errors as save_meeting_feedback (no 23514). Returns the meeting status afterwards.';

-- 5. meeting_outcome_summary (organizers, aggregate) ---------------------------------------------------
create or replace function networking.meeting_outcome_summary(p_event uuid)
returns table (
  meetings_ended integer,
  meetings_held integer,
  meetings_no_show integer,
  meetings_unmarked integer,
  ratings integer,
  ratings_useful integer,
  ratings_not_useful integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_ended integer;
  v_held integer;
  v_no_show integer;
  v_unmarked integer;
  v_ratings integer;
  v_useful integer;
begin
  if (select auth.uid()) is null or not networking.can_manage_event(p_event) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  select
    (pg_catalog.count(*) filter (where s.ends_at <= pg_catalog.now()))::integer,
    (pg_catalog.count(*) filter (where m.status = 'held'))::integer,
    (pg_catalog.count(*) filter (where m.status = 'no_show'))::integer,
    (pg_catalog.count(*) filter (where m.status = 'scheduled' and s.ends_at <= pg_catalog.now()))::integer
    into v_ended, v_held, v_no_show, v_unmarked
  from networking.meetings m
  join networking.slots s on s.event_id = m.event_id and s.id = m.slot_id
  where m.event_id = p_event and m.status <> 'cancelled';

  select
    (pg_catalog.count(*))::integer,
    (pg_catalog.count(*) filter (where f.useful))::integer
    into v_ratings, v_useful
  from networking.meeting_feedback f
  join networking.meetings m on m.event_id = f.event_id and m.id = f.meeting_id
  where f.event_id = p_event and f.useful is not null and m.status <> 'cancelled';

  meetings_ended := v_ended;
  meetings_held := v_held;
  meetings_no_show := v_no_show;
  meetings_unmarked := v_unmarked;
  ratings := v_ratings;
  -- Fewer than 3 ratings: the split could be one person's answer, so it is withheld.
  ratings_useful := case when v_ratings >= 3 then v_useful end;
  ratings_not_useful := case when v_ratings >= 3 then v_ratings - v_useful end;
  return next;
end;
$$;

comment on function networking.meeting_outcome_summary(uuid) is
  'Organizers (any org role): meetings that ended, held, no-show, not marked yet, and ratings (useful / not useful withheld below 3 ratings). Never notes or who rated. NW003 unless the caller manages the event.';

-- Grants: signed-in users only; the helpers are never called by clients. -------------------------------
revoke all on function networking.save_meeting_feedback(uuid, boolean, text) from public, anon;
grant execute on function networking.save_meeting_feedback(uuid, boolean, text) to authenticated, service_role;
revoke all on function networking.set_meeting_happened(uuid, boolean) from public, anon;
grant execute on function networking.set_meeting_happened(uuid, boolean) to authenticated, service_role;
revoke all on function networking.meeting_outcome_summary(uuid) from public, anon;
grant execute on function networking.meeting_outcome_summary(uuid) to authenticated, service_role;
revoke all on function networking._feedback_target(uuid) from public, anon, authenticated;
revoke all on function networking._meeting_answered_outcome(uuid) from public, anon, authenticated;


-- 6. export_feedback: aggregates only ---------------------------------------------------------------
-- Same signature, same checks (owner/admin of the event's organization, NW003; anon has no grant), same
-- paging and audit behaviour (the page at offset 0 writes one export.feedback row, with the row count);
-- the columns change, so the old function is dropped first.
drop function networking.export_feedback(uuid, integer, integer);

create function networking.export_feedback(p_event uuid, p_limit integer default 1000, p_offset integer default 0)
returns table (
  day date,
  time_zone text,
  meetings_ended integer,
  meetings_held integer,
  meetings_no_show integer,
  meetings_unmarked integer,
  ratings integer
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_org uuid;
  v_tz text;
  v_limit integer := least(greatest(coalesce(p_limit, 1000), 1), 1000);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_days bigint;
begin
  select e.org_id, e.time_zone into v_org, v_tz from networking.events e where e.id = p_event;
  if v_uid is null or not found or not networking.has_org_role(v_org, array['owner', 'admin']) then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  if v_offset = 0 then
    select pg_catalog.count(distinct w.day) into v_days
    from networking.meetings m
    join networking.slots s on s.event_id = m.event_id and s.id = m.slot_id
    join networking.meeting_windows w on w.event_id = s.event_id and w.id = s.window_id
    where m.event_id = p_event and m.status <> 'cancelled';
    insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, after)
    values (v_org, p_event, v_uid, 'export.feedback', 'meeting_feedback',
            pg_catalog.jsonb_build_object('rows', v_days, 'time_zone', v_tz));
  end if;

  return query
  select
    w.day,
    v_tz,
    (pg_catalog.count(*) filter (where s.ends_at <= pg_catalog.now()))::integer,
    (pg_catalog.count(*) filter (where m.status = 'held'))::integer,
    (pg_catalog.count(*) filter (where m.status = 'no_show'))::integer,
    (pg_catalog.count(*) filter (where m.status = 'scheduled' and s.ends_at <= pg_catalog.now()))::integer,
    (pg_catalog.sum(coalesce(r.n, 0)))::integer
  from networking.meetings m
  join networking.slots s on s.event_id = m.event_id and s.id = m.slot_id
  join networking.meeting_windows w on w.event_id = s.event_id and w.id = s.window_id
  left join (
    select f.meeting_id, pg_catalog.count(*) as n
    from networking.meeting_feedback f
    where f.event_id = p_event and f.useful is not null
    group by f.meeting_id
  ) r on r.meeting_id = m.id
  where m.event_id = p_event and m.status <> 'cancelled'
  group by w.day
  order by w.day
  limit v_limit offset v_offset;
end;
$$;

comment on function networking.export_feedback(uuid, integer, integer) is
  'One page (max 1000) of the feedback CSV export: per event day, meetings ended / held / no-show / not marked and the number of ratings. Aggregates only: never a rater, a note or the useful / not useful split (NET-07-5). Owner/admin only (NW003); the first page (offset 0) writes the audit_log row export.feedback.';

revoke all on function networking.export_feedback(uuid, integer, integer) from public, anon;
grant execute on function networking.export_feedback(uuid, integer, integer) to authenticated;
