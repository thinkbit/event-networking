-- NET-04-1: matchmaking core. networking.recommendation_candidates(event) returns only the people the
-- caller may be recommended: joined, not themself, not hidden, not blocked, group pair allowed,
-- something in common, visible; and nothing private about them. Runs after rls_test.sql and uses its
-- tests.* helpers.
--   users b...11..b...20 = Sample Attendee 01..10 (b...01 organizer of event 1); attendees c...01..12
--   Groups: 01 buyer, 02 seller, 03 buyer, 04 seller, 05 sponsor, 06 buyer, 07 speaker, 08 seller
--   (visibility matches), 09 buyer (hidden), 10 sponsor, 11 buyer (invited), 12 seller (invited).
--   Rules: buyer<->seller, buyer<->sponsor, buyer<->speaker, seller<->speaker.
--   06 blocked 05. 01 and 02 (and 01 and 05) have an accepted meeting.

\set ON_ERROR_STOP 1
\set QUIET 1

-- Attendee 01 (buyer): interests E-commerce, AI; seeks Payments, Logistics.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select array_agg(name order by name) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001'))
  = array['Sample Attendee 02', 'Sample Attendee 05', 'Sample Attendee 07', 'Sample Attendee 10'],
  'attendee 01 gets exactly the people they match and have not saved or skipped (02, 05, 07, 10; the seed saved 04)');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000001') = 0,
  'the caller is never recommended to themself');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000003') = 0,
  'a buyer with a shared interest is not returned: buyer to buyer may not meet');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id in ('c0000000-0000-4000-8000-000000000009', 'c0000000-0000-4000-8000-000000000008')) = 0,
  'hidden attendees and people with nothing in common are not returned');
select tests.ok((select interest_ids = array['d1000000-0000-4000-8000-000000000001'::uuid, 'd1000000-0000-4000-8000-000000000003']
    and offer_ids = array['d1000000-0000-4000-8000-000000000013'::uuid]
    and seek_ids = '{}'
  from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000002'),
  'a candidate comes with their tag ids per kind');
select tests.ok((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'networking' and p.proname = 'recommendation_candidates'
    and p.proargnames && array['email', 'user_id', 'badge_code', 'visibility', 'status', 'bio', 'links']) = 0,
  'the function exposes no email, user id, badge code, visibility, status, bio or links');
select tests.ok((select count(*) from (
    select attendee_id from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001') offset 0 limit 2
  ) x) = 2, 'the result can be paged (limit/offset)');
rollback;

-- Attendee 02 (seller): one match only. Seller to seller may not meet even with shared interests.
begin;
select tests.login('b0000000-0000-4000-8000-000000000012');
select tests.ok((select array_agg(name) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001'))
  = array['Sample Attendee 01'],
  'attendee 02 gets only 01: the seller 04 shares an interest but seller to seller may not meet');
rollback;

-- Matches-only attendees are recommended to people they match (and only those).
begin;
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 buyer: seeks cybersecurity and data privacy
select tests.ok((select array_agg(name) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001'))
  = array['Sample Attendee 08'],
  'a matches-only attendee is recommended to the buyer whose seeks they offer');
rollback;

-- Blocks, in either direction.
begin;
insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind) values
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006', 'd1000000-0000-4000-8000-000000000011', 'interest');
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 blocked 05; both now care about AI
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000005') = 0,
  'the person you blocked is not recommended');
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05 sponsor, was blocked by 06
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000006') = 0,
  'a person who blocked you is not recommended either');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')) > 0,
  'sanity: the blocked attendee still gets other recommendations');
rollback;

-- Hidden attendees never appear, even when they share a meeting request with the caller.
begin;
insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id, message, status)
select 'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000009',
       'c0000000-0000-4000-8000-000000000002', s.id, 'Sample request', 'pending'
from networking.slots s where s.event_id = 'e0000000-0000-4000-8000-000000000001' order by s.starts_at limit 1;
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 seller shares interest Fintech with 09 (buyer)
select tests.ok((select count(*) from networking.attendee_directory where id = 'c0000000-0000-4000-8000-000000000009') = 1,
  'sanity: a hidden attendee with a shared request is visible in the directory');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000009') = 0,
  'a hidden attendee is still never recommended');
rollback;

-- Visibility changes take effect at once.
begin;
update networking.attendees set visibility = 'everyone' where id = 'c0000000-0000-4000-8000-000000000009';
select tests.login('b0000000-0000-4000-8000-000000000012');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000009') = 1,
  'once visible, the former hidden attendee is recommended');
rollback;

-- Invited (not joined) and removed attendees are never recommended.
begin;
insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind) values
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000011', 'd1000000-0000-4000-8000-000000000003', 'interest');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 seller shares E-commerce with invited buyer 11
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000011') = 0,
  'an invited attendee who has not joined is not recommended');
rollback;

-- An attendee without tags gets nobody; the groups rule is dropped for everyone when the event has none.
begin;
delete from networking.attendee_tags where attendee_id = 'c0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')) = 0,
  'an attendee without tags gets no recommendations');
rollback;

begin;
delete from networking.group_rules where event_id = 'e0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 seller shares E-commerce with the seller 04
select tests.ok((select count(*) from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000004') = 1,
  'without group rules every pair may meet: the seller 04 is now recommended to the seller 02');
rollback;

-- Who may call it.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer, not an attendee
select tests.throws($$select * from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')$$,
  'NW003', 'an organizer who is not an attendee gets NW003');
select tests.login('b0000000-0000-4000-8000-000000000021'); -- account of the invited attendee 11
select tests.throws($$select * from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')$$,
  'NW003', 'someone who was invited but has not joined gets NW003');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select * from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000002')$$,
  'NW003', 'an attendee of another event gets NW003 (no cross-event reads)');
select tests.login_anon();
select tests.throws($$select * from networking.recommendation_candidates('e0000000-0000-4000-8000-000000000001')$$,
  '42501', 'anon cannot call the function');
rollback;
