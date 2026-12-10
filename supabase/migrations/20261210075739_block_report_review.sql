-- NET-02-5: blocking and reporting. The tables and the block rules (_is_blocked_between in
-- can_see_attendee, can_request_meeting, can_message, accept_meeting_request, save_contact_by_badge)
-- already exist; this migration adds what the screens need.
--
--   1. Reports are private to organizers (and read-only platform admins): the reporter no longer
--      reads their own report either, so an organizer's internal note never reaches an attendee.
--   2. One open report per reporter and person (no flooding).
--   3. my_blocked_attendees(event): the Blocked list. A blocker cannot see the person they blocked
--      in attendee_directory (that is the point of a block), so the list comes from this function,
--      which answers only for the caller and returns name, company and title, never an email.
--   4. review_attendee_report(): organizers dismiss or action a report, and may remove the person
--      from the event, in one transaction.

-- 1. Reports: managers and platform admins read; attendees only insert.
drop policy "attendee_reports_select_reporter_or_managers" on networking.attendee_reports;
create policy "attendee_reports_select_managers" on networking.attendee_reports for select to authenticated
  using (networking.can_manage_event(event_id) or (select networking.is_admin()));

-- 2. One open report per pair.
create unique index attendee_reports_one_open_per_pair
  on networking.attendee_reports (reporter_attendee_id, reported_attendee_id)
  where status = 'open';

-- 3. The caller's own Blocked list for an event.
create or replace function networking.my_blocked_attendees(p_event uuid)
returns table (attendee_id uuid, name text, company text, job_title text, blocked_at timestamptz)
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
    select a.id, a.name, a.company, a.job_title, b.created_at
    from networking.attendee_blocks b
    join networking.attendees a on a.event_id = b.event_id and a.id = b.blocked_attendee_id
    where b.event_id = p_event
      and b.blocker_attendee_id = v_me
    order by b.created_at desc, a.name;
end;
$$;

comment on function networking.my_blocked_attendees(uuid) is
  'The caller''s own blocked attendees in an event (name, company, title only). Empty for anyone who is not a joined attendee of the event.';

revoke all on function networking.my_blocked_attendees(uuid) from public, anon;
grant execute on function networking.my_blocked_attendees(uuid) to authenticated;

-- 4. Organizer review of one report.
--   p_status: 'dismissed' | 'actioned'. p_remove_attendee is allowed only with 'actioned' and sets
--   the reported attendee's status to 'removed' (they leave the directory and lose attendee access).
--   Errors: NW003 not an organizer of the event, NW005 no such report, NW013 already reviewed,
--   22023 for a bad status or for removing without actioning.
create or replace function networking.review_attendee_report(
  p_report uuid,
  p_status text,
  p_note text default null,
  p_remove_attendee boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_report networking.attendee_reports%rowtype;
  v_org uuid;
  v_note text := nullif(pg_catalog.btrim(p_note), '');
begin
  if v_uid is null then
    raise exception 'sign in to review reports' using errcode = 'NW003';
  end if;

  select * into v_report from networking.attendee_reports r where r.id = p_report for update;
  if not found or not networking.can_manage_event(v_report.event_id) then
    -- the same answer for "no such report" and "not yours": do not reveal which
    raise exception 'report not found' using errcode = 'NW005';
  end if;

  if p_status not in ('dismissed', 'actioned') then
    raise exception 'status must be dismissed or actioned' using errcode = '22023';
  end if;
  if p_remove_attendee and p_status <> 'actioned' then
    raise exception 'an attendee can only be removed when the report is actioned' using errcode = '22023';
  end if;
  if v_note is not null and pg_catalog.char_length(v_note) > 2000 then
    raise exception 'the note is limited to 2000 characters' using errcode = '22023';
  end if;
  if v_report.status <> 'open' then
    raise exception 'this report was already reviewed' using errcode = 'NW013';
  end if;

  update networking.attendee_reports
     set status = p_status, organizer_note = v_note
   where id = v_report.id;

  if p_remove_attendee then
    update networking.attendees
       set status = 'removed'
     where id = v_report.reported_attendee_id
       and event_id = v_report.event_id
       and status <> 'removed';
  end if;

  select e.org_id into v_org from networking.events e where e.id = v_report.event_id;
  insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, target_id, after)
  values (
    v_org, v_report.event_id, v_uid, 'report.' || p_status, 'attendee_reports', v_report.id,
    pg_catalog.jsonb_build_object('removed_attendee', p_remove_attendee)
  );
end;
$$;

comment on function networking.review_attendee_report(uuid, text, text, boolean) is
  'Organizers (can_manage_event) dismiss or action an open report, optionally removing the reported attendee from the event. Writes the audit log. Nothing is sent to the reported person or the reporter.';

revoke all on function networking.review_attendee_report(uuid, text, text, boolean) from public, anon;
grant execute on function networking.review_attendee_report(uuid, text, text, boolean) to authenticated;
