-- NET-07-5: meeting feedback and "did the meeting happen?". Who can write feedback
-- (save_meeting_feedback, set_meeting_happened) and who can read it (the attendee who gave it;
-- organizers only the aggregate meeting_outcome_summary). Runs after rls_test.sql.
--   Seed: 01 <-> 02 (request 92..01) and 05 <-> 01 (request 92..03) have scheduled meetings; 03 is in
--   neither; 11 is invited. Users: attendee NN = b..(10+NN); organizer b..01 and staff b..02 (org 1),
--   b..03 owns org 2, b..04 is a platform admin. Every block sets the two slots itself, so the checks
--   do not depend on today's date: slot 1 (meeting 01 <-> 02) and slot 2 (meeting 05 <-> 01).

\set ON_ERROR_STOP 1
\set QUIET 1

select id as m1 from networking.meetings where request_id = '92000000-0000-4000-8000-000000000001' \gset
select id as m2 from networking.meetings where request_id = '92000000-0000-4000-8000-000000000003' \gset
select slot_id as s1 from networking.meetings where id = :'m1' \gset
select slot_id as s2 from networking.meetings where id = :'m2' \gset

-- Structure: nobody but the RPCs writes the table, only the owner of a row reads it.
begin;
select tests.ok((select count(*) from pg_policies where schemaname = 'networking' and tablename = 'meeting_feedback') = 1
  and (select cmd from pg_policies where schemaname = 'networking' and tablename = 'meeting_feedback') = 'SELECT',
  'meeting_feedback has exactly one policy, for SELECT (no organizer, admin or write policy)');
select tests.ok((select relrowsecurity from pg_class where oid = 'networking.meeting_feedback'::regclass), 'RLS is on for meeting_feedback');
select tests.ok(not has_table_privilege('authenticated', 'networking.meeting_feedback', 'insert')
  and not has_table_privilege('authenticated', 'networking.meeting_feedback', 'update')
  and not has_table_privilege('authenticated', 'networking.meeting_feedback', 'delete')
  and not has_table_privilege('anon', 'networking.meeting_feedback', 'select'),
  'signed-in users cannot insert, update or delete feedback directly, and anon cannot read it');
select tests.ok(not has_function_privilege('authenticated', 'networking._feedback_target(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'networking._meeting_answered_outcome(uuid)', 'execute'),
  'the internal helpers are not callable by clients');
select tests.ok(not has_function_privilege('anon', 'networking.save_meeting_feedback(uuid, boolean, text)', 'execute')
  and not has_function_privilege('anon', 'networking.set_meeting_happened(uuid, boolean)', 'execute')
  and not has_function_privilege('anon', 'networking.meeting_outcome_summary(uuid)', 'execute'),
  'anon cannot call the feedback functions');
select tests.ok(pg_get_function_result('networking.meeting_outcome_summary(uuid)'::regprocedure) !~* 'note|attendee|useful boolean',
  'the organizer summary has counts only: no note, no attendee');
rollback;

-- After the slot ends, not before.
begin;
alter table networking.slots drop constraint slots_no_overlap; -- test times may overlap seed slots; rolled back with the block
update networking.slots set starts_at = now() + interval '1 day', ends_at = now() + interval '1 day 15 minutes' where id = :'s1';
delete from networking.meeting_feedback;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.throws(format($$select networking.save_meeting_feedback(%L, true, 'Good')$$, :'m1'), 'NW018', 'feedback before the slot ends is refused (NW018)');
select tests.throws(format($$select networking.set_meeting_happened(%L, true)$$, :'m1'), 'NW018', 'marking "happened" before the slot ends is refused (NW018)');
reset role;
update networking.slots set starts_at = now() - interval '5 minutes', ends_at = now() + interval '5 minutes' where id = :'s1';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws(format($$select networking.save_meeting_feedback(%L, true, 'Good')$$, :'m1'), 'NW018', 'a meeting still in progress cannot be rated either');
reset role;
update networking.slots set ends_at = now() - interval '1 second' where id = :'s1';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok(networking.save_meeting_feedback(:'m1', true, 'Good') is not null, 'one second after the slot ended, feedback is accepted');
rollback;

-- Rating: each attendee their own, replaceable, validated.
begin;
alter table networking.slots drop constraint slots_no_overlap; -- test times may overlap seed slots; rolled back with the block
update networking.slots set starts_at = now() - interval '2 hours', ends_at = now() - interval '105 minutes' where id = :'s1';
delete from networking.meeting_feedback;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.ok(networking.save_meeting_feedback(:'m1', true, E'  Useful intro to the sample gateway.\r\n  ') is not null, '01 rates the meeting useful with a note');
select tests.ok((select note from networking.meeting_feedback where attendee_id = 'c0000000-0000-4000-8000-000000000001' and meeting_id = :'m1') = 'Useful intro to the sample gateway.',
  'the note is stored trimmed');
select tests.ok((select useful from networking.meeting_feedback where meeting_id = :'m1'), '01 reads their own rating');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02
select tests.ok((select count(*) from networking.meeting_feedback) = 0, '02 cannot read what 01 said (the other person of the same meeting)');
select tests.ok(networking.save_meeting_feedback(:'m1', false) is not null, '02 rates the same meeting not useful, no note');
select tests.ok((select count(*) from networking.meeting_feedback) = 1 and (select not useful and note is null from networking.meeting_feedback),
  '02 reads only their own row');
reset role;
select tests.ok((select count(*) from networking.meeting_feedback where meeting_id = :'m1') = 2, 'two rows exist, one per attendee');
select tests.login('b0000000-0000-4000-8000-000000000011');
select networking.save_meeting_feedback(:'m1', false, 'Changed my mind');
select tests.ok((select count(*) from networking.meeting_feedback where meeting_id = :'m1') = 1
  and (select not useful and note = 'Changed my mind' from networking.meeting_feedback where meeting_id = :'m1'),
  'rating again replaces the rating (still one row for 01)');
select networking.save_meeting_feedback(:'m1', true, '   ');
select tests.ok((select note is null from networking.meeting_feedback where meeting_id = :'m1'), 'a blank note is stored as no note');
select tests.ok(networking.save_meeting_feedback(:'m1', true, repeat('x', 1000)) is not null, 'a note of exactly 1,000 characters is accepted');
select tests.throws(format($$select networking.save_meeting_feedback(%L, true, repeat('x', 1001))$$, :'m1'), '23514', 'a note of 1,001 characters is refused');
select tests.ok((select char_length(note) from networking.meeting_feedback where meeting_id = :'m1') = 1000, '... and the earlier note is kept');
select tests.throws(format($$select networking.save_meeting_feedback(%L, null, 'x')$$, :'m1'), '22023', 'a rating needs useful or not useful');
select networking.save_meeting_feedback(:'m1', true, E'<script>alert(1)</script> **bold**');
select tests.ok((select note from networking.meeting_feedback where meeting_id = :'m1') = E'<script>alert(1)</script> **bold**', 'markup is stored as typed (plain text, escaped on display)');
rollback;

-- Not yours: one answer for every reason.
begin;
alter table networking.slots drop constraint slots_no_overlap; -- test times may overlap seed slots; rolled back with the block
update networking.slots set starts_at = now() - interval '2 hours', ends_at = now() - interval '105 minutes' where id = :'s1';
delete from networking.meeting_feedback;
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03, not in meeting 1
select tests.throws(format($$select networking.save_meeting_feedback(%L, true, 'Hi')$$, :'m1'), 'NW003', 'an attendee who is not in the meeting cannot rate it');
select tests.throws(format($$select networking.set_meeting_happened(%L, true)$$, :'m1'), 'NW003', 'an attendee who is not in the meeting cannot say it happened');
select tests.throws($$select networking.save_meeting_feedback('d9999999-0000-4000-8000-000000000000', true, 'Hi')$$, 'NW003', 'an unknown meeting answers the same (NW003)');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer, not an attendee
select tests.throws(format($$select networking.save_meeting_feedback(%L, true, 'Hi')$$, :'m1'), 'NW003', 'an organizer who is not in the meeting cannot rate it');
select tests.throws(format($$select networking.set_meeting_happened(%L, false)$$, :'m1'), 'NW003', 'an organizer cannot use the attendee control (they mark outcomes in the meetings table)');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- other organization
select tests.throws(format($$select networking.save_meeting_feedback(%L, true, 'Hi')$$, :'m1'), 'NW003', 'someone from another organization cannot rate it');
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.throws(format($$select networking.save_meeting_feedback(%L, true, 'Hi')$$, :'m1'), 'NW003', 'a platform admin cannot rate it');
select tests.login_anon();
select tests.throws(format($$select networking.save_meeting_feedback(%L, true, 'Hi')$$, :'m1'), '42501', 'anon cannot call save_meeting_feedback');
select tests.throws(format($$select networking.set_meeting_happened(%L, true)$$, :'m1'), '42501', 'anon cannot call set_meeting_happened');
reset role;
select tests.ok((select count(*) from networking.meeting_feedback) = 0, 'none of those attempts wrote a row');
-- A removed attendee no longer counts as joined.
update networking.attendees set status = 'removed' where id = 'c0000000-0000-4000-8000-000000000002';
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02
select tests.throws(format($$select networking.save_meeting_feedback(%L, true, 'Hi')$$, :'m1'), 'NW003', 'a removed attendee cannot rate');
rollback;

-- A cancelled meeting has no feedback.
begin;
alter table networking.slots drop constraint slots_no_overlap; -- test times may overlap seed slots; rolled back with the block
update networking.slots set starts_at = now() - interval '2 hours', ends_at = now() - interval '105 minutes' where id = :'s1';
update networking.meetings set status = 'cancelled' where id = :'m1';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws(format($$select networking.save_meeting_feedback(%L, true, 'Hi')$$, :'m1'), 'NW004', 'a cancelled meeting cannot be rated (NW004)');
select tests.throws(format($$select networking.set_meeting_happened(%L, true)$$, :'m1'), 'NW004', 'a cancelled meeting cannot be marked as happened (NW004)');
rollback;

-- Direct writes and reads of the table.
begin;
alter table networking.slots drop constraint slots_no_overlap; -- test times may overlap seed slots; rolled back with the block
update networking.slots set starts_at = now() - interval '2 hours', ends_at = now() - interval '105 minutes' where id = :'s1';
delete from networking.meeting_feedback;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select networking.save_meeting_feedback(:'m1', true, 'Mine');
select tests.throws(format($$insert into networking.meeting_feedback (event_id, meeting_id, attendee_id, useful)
  values ('e0000000-0000-4000-8000-000000000001', %L, 'c0000000-0000-4000-8000-000000000001', false)$$, :'m1'), '42501',
  'an attendee cannot insert a feedback row directly');
select tests.throws(format($$update networking.meeting_feedback set useful = false where meeting_id = %L$$, :'m1'), '42501', 'an attendee cannot update a feedback row directly');
select tests.throws(format($$update networking.meeting_feedback set happened = true where meeting_id = %L$$, :'m1'), '42501', 'nor set "happened" directly (it must change the meeting status through the function)');
select tests.throws(format($$delete from networking.meeting_feedback where meeting_id = %L$$, :'m1'), '42501', 'an attendee cannot delete a feedback row');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 writing as 01
select tests.throws(format($$insert into networking.meeting_feedback (event_id, meeting_id, attendee_id, useful)
  values ('e0000000-0000-4000-8000-000000000001', %L, 'c0000000-0000-4000-8000-000000000001', false)$$, :'m1'), '42501', 'nor write a row as someone else');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer, owner of org 1
select tests.ok((select count(*) from networking.meeting_feedback) = 0, 'an organizer (owner) reads no raw feedback row');
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org staff
select tests.ok((select count(*) from networking.meeting_feedback) = 0, 'org staff read no raw feedback row');
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.ok((select count(*) from networking.meeting_feedback) = 0, 'a platform admin reads no raw feedback row');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- other organization
select tests.ok((select count(*) from networking.meeting_feedback) = 0, 'another organization reads no raw feedback row');
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03
select tests.ok((select count(*) from networking.meeting_feedback) = 0, 'an attendee outside the meeting reads nothing');
select tests.login_anon();
select tests.throws($$select count(*) from networking.meeting_feedback$$, '42501', 'anon cannot read the table');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.meeting_feedback) = 1, 'the author still reads their own row');
rollback;

-- "Did it happen?": either attendee, and what it does to the meeting.
begin;
alter table networking.slots drop constraint slots_no_overlap; -- test times may overlap seed slots; rolled back with the block
update networking.slots set starts_at = now() - interval '90 minutes', ends_at = now() - interval '75 minutes' where id = :'s2';
delete from networking.meeting_feedback;
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05
select tests.ok(networking.set_meeting_happened(:'m2', true) = 'held', '05 says it happened: the meeting becomes held');
select tests.ok((select status from networking.meetings where id = :'m2') = 'held', '... and 05 sees it as held');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.ok((select status from networking.meetings where id = :'m2') = 'held', 'the other attendee sees the meeting as held (the outcome is shared)');
select tests.ok((select count(*) from networking.meeting_feedback) = 0, '... but not 05''s answer');
select tests.ok(networking.set_meeting_happened(:'m2', false) = 'held', '01 saying it did not happen does not undo 05 saying it did');
reset role;
select tests.ok((select count(*) from networking.audit_log where action = 'meeting.held' and target_id = :'m2') = 1,
  'the change to held is audited once');
select tests.ok((select after ->> 'source' from networking.audit_log where action = 'meeting.held' and target_id = :'m2') = 'attendee',
  '... as made by an attendee');
select tests.ok((select count(*) from networking.contacts
  where (owner_attendee_id = 'c0000000-0000-4000-8000-000000000001' and contact_attendee_id = 'c0000000-0000-4000-8000-000000000005')
     or (owner_attendee_id = 'c0000000-0000-4000-8000-000000000005' and contact_attendee_id = 'c0000000-0000-4000-8000-000000000001')) = 2,
  'held meetings save both people as contacts (the existing rule applies)');
select tests.login('b0000000-0000-4000-8000-000000000015');
select networking.set_meeting_happened(:'m2', true);
reset role;
select tests.ok((select count(*) from networking.audit_log where action = 'meeting.held' and target_id = :'m2') = 1, 'answering the same again changes and audits nothing');
rollback;

begin;
alter table networking.slots drop constraint slots_no_overlap; -- test times may overlap seed slots; rolled back with the block
update networking.slots set starts_at = now() - interval '90 minutes', ends_at = now() - interval '75 minutes' where id = :'s2';
delete from networking.meeting_feedback;
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05
select tests.ok(networking.set_meeting_happened(:'m2', false) = 'no_show', 'one attendee says it did not happen and nobody says it did: no_show');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.ok(networking.set_meeting_happened(:'m2', true) = 'held', 'the other says it did: held');
select tests.ok(networking.set_meeting_happened(:'m2', false) = 'no_show', 'when both say it did not, it goes back to no_show');
select tests.login('b0000000-0000-4000-8000-000000000015');
select tests.ok(networking.set_meeting_happened(:'m2', true) = 'held', 'a correction by the first attendee makes it held again');
reset role;
select tests.ok((select count(*) from networking.meeting_feedback where meeting_id = :'m2') = 2, 'each attendee has one row (their own answer)');
select tests.ok((select count(*) from networking.audit_log where target_id = :'m2' and action in ('meeting.held', 'meeting.no_show')) = 4,
  'each change of status is audited (no_show, held, no_show, held)');
rollback;

-- An organizer's mark is not overwritten by attendee answers.
begin;
alter table networking.slots drop constraint slots_no_overlap; -- test times may overlap seed slots; rolled back with the block
update networking.slots set starts_at = now() - interval '90 minutes', ends_at = now() - interval '75 minutes' where id = :'s2';
delete from networking.meeting_feedback;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer
select networking.mark_meeting_outcome(:'m2', 'no_show');
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05
select tests.ok(networking.set_meeting_happened(:'m2', true) = 'no_show', 'an attendee''s answer does not overwrite the organizer''s no_show');
select tests.ok((select status from networking.meetings where id = :'m2') = 'no_show', '... the status stays no_show');
reset role;
select tests.ok((select happened from networking.meeting_feedback where meeting_id = :'m2' and attendee_id = 'c0000000-0000-4000-8000-000000000005'),
  '... but the answer is kept');
rollback;

begin;
alter table networking.slots drop constraint slots_no_overlap; -- test times may overlap seed slots; rolled back with the block
update networking.slots set starts_at = now() - interval '90 minutes', ends_at = now() - interval '75 minutes' where id = :'s2';
delete from networking.meeting_feedback;
select tests.login('b0000000-0000-4000-8000-000000000015');
select networking.set_meeting_happened(:'m2', true); -- held by the attendees
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.mark_meeting_outcome(:'m2', 'no_show'); -- organizer corrects it
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok(networking.set_meeting_happened(:'m2', true) = 'no_show', 'after an organizer corrected held to no_show, a later attendee answer leaves it');
select tests.throws(format($$select networking.set_meeting_happened(%L, null)$$, :'m2'), '22023', 'the answer must be yes or no');
rollback;

-- Rating and "happened" live on the same row without touching each other.
begin;
alter table networking.slots drop constraint slots_no_overlap; -- test times may overlap seed slots; rolled back with the block
update networking.slots set starts_at = now() - interval '90 minutes', ends_at = now() - interval '75 minutes' where id = :'s2';
delete from networking.meeting_feedback;
select tests.login('b0000000-0000-4000-8000-000000000015');
select networking.save_meeting_feedback(:'m2', true, 'Great');
select networking.set_meeting_happened(:'m2', true);
select tests.ok((select useful and happened and note = 'Great' from networking.meeting_feedback where meeting_id = :'m2'), 'one row holds the rating, the note and the answer');
select networking.save_meeting_feedback(:'m2', false, 'Changed');
select tests.ok((select not useful and happened and note = 'Changed' from networking.meeting_feedback where meeting_id = :'m2'), 'rating again keeps the "happened" answer');
select networking.set_meeting_happened(:'m2', false);
select tests.ok((select not useful and happened is false and note = 'Changed' from networking.meeting_feedback where meeting_id = :'m2'), 'answering again keeps the rating and the note');
rollback;

-- The organizer aggregate.
begin;
alter table networking.slots drop constraint slots_no_overlap; -- test times may overlap seed slots; rolled back with the block
update networking.slots set starts_at = now() - interval '2 hours', ends_at = now() - interval '105 minutes' where id = :'s1';
update networking.slots set starts_at = now() - interval '90 minutes', ends_at = now() - interval '75 minutes' where id = :'s2';
delete from networking.meeting_feedback;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer
select tests.ok((select meetings_ended = 2 and meetings_held = 0 and meetings_no_show = 0 and meetings_unmarked = 2 and ratings = 0
  from networking.meeting_outcome_summary('e0000000-0000-4000-8000-000000000001')), 'two ended meetings, none marked, no ratings');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select networking.set_meeting_happened(:'m1', true);
select networking.save_meeting_feedback(:'m1', true, 'Private note of 01');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02
select networking.save_meeting_feedback(:'m1', false, 'Private note of 02');
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05
select networking.set_meeting_happened(:'m2', false);
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select meetings_ended = 2 and meetings_held = 1 and meetings_no_show = 1 and meetings_unmarked = 0 and ratings = 2
  from networking.meeting_outcome_summary('e0000000-0000-4000-8000-000000000001')), 'held 1, no-show 1, none unmarked, 2 ratings');
select tests.ok((select ratings_useful is null and ratings_not_useful is null
  from networking.meeting_outcome_summary('e0000000-0000-4000-8000-000000000001')),
  'with fewer than 3 ratings the useful / not useful split is withheld (it could be one person''s answer)');
select tests.login('b0000000-0000-4000-8000-000000000015');
select networking.save_meeting_feedback(:'m2', true);
select tests.login('b0000000-0000-4000-8000-000000000002'); -- staff
select tests.ok((select ratings = 3 and ratings_useful = 2 and ratings_not_useful = 1
  from networking.meeting_outcome_summary('e0000000-0000-4000-8000-000000000001')), 'from 3 ratings the split is shown (2 useful, 1 not), also to staff');
select tests.ok(not exists (select 1 from networking.meeting_outcome_summary('e0000000-0000-4000-8000-000000000001') s where s::text ~* 'private note'),
  'the summary never contains a note');
select tests.ok((select count(*) from networking.meeting_feedback) = 0, '... and organizers still read no raw row');
-- Cancelled and future meetings do not count.
reset role;
update networking.meetings set status = 'cancelled' where id = :'m2';
update networking.slots set starts_at = now() + interval '1 day', ends_at = now() + interval '1 day 15 minutes' where id = :'s1';
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select meetings_ended = 0 and meetings_held = 1 and meetings_no_show = 0 and meetings_unmarked = 0 and ratings = 2
  from networking.meeting_outcome_summary('e0000000-0000-4000-8000-000000000001')),
  'a cancelled meeting leaves the counts (and its ratings); a meeting that has not ended is not "ended"');
rollback;

-- The CSV export (export_feedback, NET-08-3) is aggregates only: the organizer-visible path for
-- feedback cannot hand out a rater, an email or a note.
begin;
alter table networking.slots drop constraint slots_no_overlap; -- test times may overlap seed slots; rolled back with the block
update networking.slots set starts_at = now() - interval '2 hours', ends_at = now() - interval '105 minutes' where id = :'s1';
update networking.slots set starts_at = now() - interval '90 minutes', ends_at = now() - interval '75 minutes' where id = :'s2';
delete from networking.meeting_feedback;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select networking.set_meeting_happened(:'m1', true);
select networking.save_meeting_feedback(:'m1', true, 'Private note of 01');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02
select networking.save_meeting_feedback(:'m1', false, 'Private note of 02');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- owner
select tests.ok((select count(*) = 1 and sum(ratings) = 2 and sum(meetings_held) = 1 and sum(meetings_ended) = 2
  from networking.export_feedback('e0000000-0000-4000-8000-000000000001')),
  'export_feedback: per day counts (2 ended, 1 held, 2 ratings)');
select tests.ok(not exists (
  select 1 from networking.export_feedback('e0000000-0000-4000-8000-000000000001') x
  where to_jsonb(x)::text ~* 'private note|@example|Sample Attendee|useful'),
  'export_feedback: no note, no email, no name, no useful / not useful split');
select tests.ok((select count(*) from networking.audit_log where action = 'export.feedback') = 2
  and (select bool_and((after->>'rows')::int = 1) from networking.audit_log where action = 'export.feedback'),
  'export_feedback: one audit row per call (two so far), counting day rows');
select tests.login('b0000000-0000-4000-8000-000000000002'); -- staff
select tests.throws($$select * from networking.export_feedback('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'export_feedback: staff are still refused');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- other organization
select tests.throws($$select * from networking.export_feedback('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'export_feedback: another organization is refused');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee
select tests.throws($$select * from networking.export_feedback('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'export_feedback: an attendee is refused');
select tests.login_anon();
select tests.throws($$select * from networking.export_feedback('e0000000-0000-4000-8000-000000000001')$$, '42501', 'export_feedback: anon is refused');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- other organization
select tests.throws($$select * from networking.meeting_outcome_summary('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'another organization cannot read the summary');
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.throws($$select * from networking.meeting_outcome_summary('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'a platform admin cannot read the summary');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee
select tests.throws($$select * from networking.meeting_outcome_summary('e0000000-0000-4000-8000-000000000001')$$, 'NW003', 'an attendee cannot read the summary');
select tests.login_anon();
select tests.throws($$select * from networking.meeting_outcome_summary('e0000000-0000-4000-8000-000000000001')$$, '42501', 'anon cannot read the summary');
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$select * from networking.meeting_outcome_summary('e0000000-0000-4000-8000-0000000000ff')$$, 'NW003', 'an unknown event answers like a foreign one');
rollback;
