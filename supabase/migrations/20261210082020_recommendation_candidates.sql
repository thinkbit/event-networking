-- NET-04-1: matchmaking core. One RPC, no new tables (so no new RLS policies):
-- networking.recommendation_candidates(event) returns the people the CALLER may be recommended.
--
-- The app ranks them with scoreMatch() / rankRecommendations() (src/lib/domain/matching.ts), so the
-- weights and the plain-words reasons live in one place. The database decides WHO may appear; it
-- never returns anyone the caller must not see. A person is returned only when ALL of these hold:
--   * the caller has joined the event (otherwise NW003), and the person has joined it too
--   * the person is not the caller
--   * the person's visibility is not 'hidden' (stricter than the directory: a hidden attendee who
--     once shared a request with the caller is still never recommended)
--   * no block exists between them, in either direction
--   * their groups may meet, in either direction (networking._group_pair_allowed, so an event
--     without group rules allows every pair)
--   * they have something in common: a shared interest or an offer that meets a seek, either way
--     (networking._is_match, the database twin of "scoreMatch() > 0"), so people with nothing to
--     say to each other are not returned at all
--   * the person is visible to the caller (networking._attendee_visible_to: 'matches'-only people
--     are included because the pair matches)
-- Columns are the safe ones from attendee_directory plus the person's tag ids per kind: no email,
-- user id or badge code. Order: name, then id (stable); callers page with .range().

create or replace function networking.recommendation_candidates(p_event uuid)
returns table (
  attendee_id uuid,
  name text,
  company text,
  job_title text,
  photo_path text,
  group_id uuid,
  interest_ids uuid[],
  offer_ids uuid[],
  seek_ids uuid[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  v_me := networking.my_attendee_id(p_event);
  if v_me is null then
    raise exception 'not allowed' using errcode = 'NW003';
  end if;

  return query
  select
    a.id,
    a.name,
    a.company,
    a.job_title,
    a.photo_path,
    a.group_id,
    coalesce(pg_catalog.array_agg(t.tag_id order by t.tag_id) filter (where t.kind = 'interest'), '{}'::uuid[]),
    coalesce(pg_catalog.array_agg(t.tag_id order by t.tag_id) filter (where t.kind = 'offer'), '{}'::uuid[]),
    coalesce(pg_catalog.array_agg(t.tag_id order by t.tag_id) filter (where t.kind = 'seek'), '{}'::uuid[])
  from networking.attendees a
  left join networking.attendee_tags t on t.event_id = a.event_id and t.attendee_id = a.id
  where a.event_id = p_event
    and a.status = 'joined'
    and a.id <> v_me
    and a.visibility <> 'hidden'
    and not networking._is_blocked_between(v_me, a.id)
    and networking._is_match(v_me, a.id)
    and networking._attendee_visible_to(v_me, a.id)
  group by a.id, a.name, a.company, a.job_title, a.photo_path, a.group_id
  order by a.name, a.id;
end;
$$;

comment on function networking.recommendation_candidates(uuid) is
  'People the caller may be recommended in an event: joined, not the caller, not hidden, not blocked, group pair allowed either way, something in common, visible to the caller. With their tag ids per kind. Ranked by the app (scoreMatch). Errors: NW003 (caller has not joined the event).';

revoke all on function networking.recommendation_candidates(uuid) from public, anon;
grant execute on function networking.recommendation_candidates(uuid) to authenticated;
