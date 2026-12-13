-- Journey tests only (never part of the seed or of a migration).
--
-- The seed's meeting times are fixed dates (10 and 11 Dec 2026). The request form only offers times
-- that have not started yet, so once those dates are over no journey could book a meeting. This moves
-- the seed event (event 1) so that its first day is tomorrow in the event's time zone. The times of
-- day, the 15- and 20-minute slots, the break, the existing meetings and requests all keep their
-- relative positions. It does nothing while the first day is still in the future, so it is safe to
-- run before every journey run.
begin;
set local session_replication_role = replica; -- skip the guard triggers; this is test setup on a local database

do $$
declare
  v_event constant uuid := 'e0000000-0000-4000-8000-000000000001';
  v_tz    constant text := 'Asia/Manila';
  v_first date;
  v_target date := ((now() at time zone 'Asia/Manila')::date + 1);
  v_shift interval;
begin
  select min(starts_on) into v_first from networking.events where id = v_event;
  if v_first is null or v_first >= v_target then
    return;
  end if;
  v_shift := (v_target - v_first) * interval '1 day';

  update networking.events
     set starts_on = starts_on + (v_target - v_first), ends_on = ends_on + (v_target - v_first)
   where id = v_event;

  update networking.meeting_windows w
     set day = w.day + (v_target - v_first),
         start_at = ((w.start_at at time zone v_tz) + v_shift) at time zone v_tz,
         end_at = ((w.end_at at time zone v_tz) + v_shift) at time zone v_tz,
         breaks = coalesce((
           select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'start_at', pg_catalog.to_char(((b.item ->> 'start_at')::timestamptz at time zone v_tz) + v_shift, 'YYYY-MM-DD"T"HH24:MI:SS') || '+08:00',
             'end_at',   pg_catalog.to_char(((b.item ->> 'end_at')::timestamptz   at time zone v_tz) + v_shift, 'YYYY-MM-DD"T"HH24:MI:SS') || '+08:00'))
           from pg_catalog.jsonb_array_elements(w.breaks) as b (item)), '[]'::jsonb)
   where w.event_id = v_event;

  update networking.slots s
     set starts_at = ((s.starts_at at time zone v_tz) + v_shift) at time zone v_tz,
         ends_at = ((s.ends_at at time zone v_tz) + v_shift) at time zone v_tz
   where s.event_id = v_event;
end $$;
commit;
