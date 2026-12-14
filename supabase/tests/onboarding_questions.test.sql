-- NET-03-5 Interests & intents (Stretch): onboarding questions whose answers become interests.
-- Runs after rls_test.sql (which creates the tests.* helpers). Each block is rolled back.
--
-- Seed (supabase/seed.sql): event 1 = e...01 (org 1), event 2 = e...02 (org 2). Org 1 owner b...01,
-- staff b...02; org 2 owner b...03. Attendee 06 = c...06 (user b...16, interest Healthtech d1...05);
-- attendee 01 = c...01 (user b...11). Tags d1...01 Fintech, 02 Agritech, 11 AI, 13 Payments.
--
-- Fixture (tests.onboarding_fixture, as the table owner):
--   Q1 a5...01 single, required: O1 a6...01 -> Fintech, O2 a6...02 -> Agritech
--   Q2 a5...02 multiple, optional: O3 a6...03 -> AI, O4 a6...04 -> Payments, O5 a6...05 -> Fintech

\set ON_ERROR_STOP 1
\set QUIET 1

create function tests.onboarding_fixture()
returns void
language sql
as $$
  insert into networking.onboarding_questions (id, event_id, prompt, kind, required, sort_order) values
    ('a5000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'What brings you here?', 'single', true, 1),
    ('a5000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001', 'Which topics?', 'multiple', false, 2);
  insert into networking.onboarding_options (id, event_id, question_id, tag_id, label, sort_order) values
    ('a6000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'Payments for retail', 1),
    ('a6000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000002', 'Farming', 2),
    ('a6000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000011', 'AI', 1),
    ('a6000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000013', 'Payments', 2),
    ('a6000000-0000-4000-8000-000000000005', 'e0000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000001', 'Fintech', 3);
$$;

create function tests.interests_of(p_attendee uuid)
returns uuid[]
language sql
as $$
  select coalesce(array_agg(tag_id order by tag_id), '{}') from networking.attendee_tags
  where attendee_id = p_attendee and kind = 'interest';
$$;

grant execute on all functions in schema tests to anon, authenticated;

-- ==========================================================================================
-- 1. Organizers write questions and options; attendees read them; others get nothing
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
insert into networking.onboarding_questions (id, event_id, prompt, kind, required)
values ('a5000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000001', '  What   do you sell? ', 'multiple', false);
select tests.ok((select prompt from networking.onboarding_questions where id = 'a5000000-0000-4000-8000-0000000000a1') = 'What do you sell?',
  'staff can add a question; the prompt is trimmed and inner spaces collapsed');
insert into networking.onboarding_options (event_id, question_id, tag_id, label)
values ('e0000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-0000000000a1', 'd1000000-0000-4000-8000-000000000003', ' Online  shop ');
select tests.ok((select label from networking.onboarding_options where question_id = 'a5000000-0000-4000-8000-0000000000a1') = 'Online shop',
  'staff can add an option mapped to a tag; the label is normalized');
select tests.throws($$insert into networking.onboarding_options (event_id, question_id, tag_id, label)
  values ('e0000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-0000000000a1', 'd1000000-0000-4000-8000-000000000003', 'Again')$$,
  '23505', 'one option per tag in a question');
select tests.throws($$insert into networking.onboarding_questions (event_id, prompt, kind)
  values ('e0000000-0000-4000-8000-000000000001', 'Pick', 'ranking')$$, '23514', 'kind is single or multiple');
select tests.throws($$insert into networking.onboarding_questions (event_id, prompt)
  values ('e0000000-0000-4000-8000-000000000001', '   ')$$, '23514', 'an empty prompt is refused');
update networking.onboarding_questions set required = true, kind = 'single' where id = 'a5000000-0000-4000-8000-0000000000a1';
select tests.ok((select required and kind = 'single' from networking.onboarding_questions where id = 'a5000000-0000-4000-8000-0000000000a1'),
  'staff can mark a question required and change its kind');
rollback;

begin;
select tests.onboarding_fixture();
select tests.login('b0000000-0000-4000-8000-000000000016'); -- attendee 06
select tests.ok((select count(*) from networking.onboarding_questions) = 2 and (select count(*) from networking.onboarding_options) = 5,
  'a joined attendee reads the event''s questions and options');
select tests.throws($$insert into networking.onboarding_questions (event_id, prompt)
  values ('e0000000-0000-4000-8000-000000000001', 'Mine')$$, '42501', 'an attendee cannot add a question');
update networking.onboarding_questions set required = false;
delete from networking.onboarding_options;
select tests.ok((select count(*) from networking.onboarding_options) = 5
                and (select count(*) from networking.onboarding_questions where required) = 1,
  'an attendee cannot change or delete questions or options (no rows touched)');

select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.ok((select count(*) from networking.onboarding_questions) = 0, 'another org''s owner sees none of event 1''s questions');
select tests.throws($$insert into networking.onboarding_questions (event_id, prompt)
  values ('e0000000-0000-4000-8000-000000000001', 'Cross-org')$$, '42501', 'another org''s owner cannot add a question to event 1');
select tests.throws($$insert into networking.onboarding_options (event_id, question_id, tag_id, label)
  values ('e0000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000003', 'X')$$,
  '42501', 'another org''s owner cannot add an option to event 1');

select tests.login_anon();
select tests.throws($$select count(*) from networking.onboarding_questions$$, '42501', 'anon cannot read questions');
select tests.throws($$select networking.set_my_onboarding_answers('e0000000-0000-4000-8000-000000000001', '{}')$$,
  '42501', 'anon cannot call set_my_onboarding_answers');
rollback;

-- An option must use a tag of the same event, and cannot move to another question.
begin;
select tests.onboarding_fixture();
insert into networking.tag_categories (id, event_id, name) values ('d0000000-0000-4000-8000-0000000000e2', 'e0000000-0000-4000-8000-000000000002', 'Other');
insert into networking.tags (id, event_id, category_id, name) values ('d1000000-0000-4000-8000-0000000000e2', 'e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-0000000000e2', 'Other tag');
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$insert into networking.onboarding_options (event_id, question_id, tag_id, label)
  values ('e0000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-0000000000e2', 'X')$$,
  '23503', 'an option cannot use a tag of another event');
select tests.throws($$update networking.onboarding_options set question_id = 'a5000000-0000-4000-8000-000000000002'
  where id = 'a6000000-0000-4000-8000-000000000001'$$, 'NW003', 'an option cannot move to another question');
rollback;

-- ==========================================================================================
-- 2. Answering: checks
-- ==========================================================================================
begin;
select tests.onboarding_fixture();
select tests.login('b0000000-0000-4000-8000-000000000016'); -- attendee 06
select tests.throws($$select networking.set_my_onboarding_answers('e0000000-0000-4000-8000-000000000001',
  array['a6000000-0000-4000-8000-000000000003']::uuid[])$$, 'NW022', 'the required question must be answered');
select tests.throws($$select networking.set_my_onboarding_answers('e0000000-0000-4000-8000-000000000001',
  array['a6000000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000002']::uuid[])$$,
  'NW021', 'a single-choice question takes one answer');
select tests.throws($$select networking.set_my_onboarding_answers('e0000000-0000-4000-8000-000000000001',
  array['a6000000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-0000000000ff']::uuid[])$$,
  'NW005', 'an unknown option is refused');
select tests.throws($$select networking.set_my_onboarding_answers('e0000000-0000-4000-8000-000000000001',
  array['a6000000-0000-4000-8000-000000000001', null]::uuid[])$$, '22004', 'a null option is refused');
select tests.ok(tests.interests_of('c0000000-0000-4000-8000-000000000006') = array['d1000000-0000-4000-8000-000000000005']::uuid[]
                and not exists (select 1 from networking.onboarding_answers)
                and not exists (select 1 from networking.onboarding_submissions),
  'a refused save changes nothing');
select tests.throws($$insert into networking.onboarding_answers (event_id, attendee_id, question_id, option_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006',
          'a5000000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000001')$$,
  '42501', 'answers cannot be inserted directly (only through the RPC)');
select tests.throws($$insert into networking.onboarding_submissions (event_id, attendee_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006')$$,
  '42501', 'submissions cannot be inserted directly');

select tests.login('b0000000-0000-4000-8000-000000000001'); -- org owner, not an attendee
select tests.throws($$select networking.set_my_onboarding_answers('e0000000-0000-4000-8000-000000000001',
  array['a6000000-0000-4000-8000-000000000001']::uuid[])$$, 'NW003', 'someone who has not joined cannot answer');
rollback;

-- A required question without options is never shown, so it does not block saving.
begin;
select tests.onboarding_fixture();
insert into networking.onboarding_questions (event_id, prompt, kind, required)
values ('e0000000-0000-4000-8000-000000000001', 'Not ready yet', 'single', true);
select tests.login('b0000000-0000-4000-8000-000000000016');
select networking.set_my_onboarding_answers('e0000000-0000-4000-8000-000000000001', array['a6000000-0000-4000-8000-000000000001']::uuid[]);
select tests.ok(exists (select 1 from networking.onboarding_submissions), 'a required question without options does not block saving');
rollback;

-- An option of another event is unknown in this one.
begin;
select tests.onboarding_fixture();
insert into networking.tag_categories (id, event_id, name) values ('d0000000-0000-4000-8000-0000000000e2', 'e0000000-0000-4000-8000-000000000002', 'Other');
insert into networking.tags (id, event_id, category_id, name) values ('d1000000-0000-4000-8000-0000000000e2', 'e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-0000000000e2', 'Other tag');
insert into networking.onboarding_questions (id, event_id, prompt) values ('a5000000-0000-4000-8000-0000000000e2', 'e0000000-0000-4000-8000-000000000002', 'Elsewhere');
insert into networking.onboarding_options (id, event_id, question_id, tag_id, label)
values ('a6000000-0000-4000-8000-0000000000e2', 'e0000000-0000-4000-8000-000000000002', 'a5000000-0000-4000-8000-0000000000e2', 'd1000000-0000-4000-8000-0000000000e2', 'Other');
select tests.login('b0000000-0000-4000-8000-000000000016');
select tests.throws($$select networking.set_my_onboarding_answers('e0000000-0000-4000-8000-000000000001',
  array['a6000000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-0000000000e2']::uuid[])$$,
  'NW005', 'an option of another event is refused');
rollback;

-- ==========================================================================================
-- 3. Answers become interests, and follow later changes
-- ==========================================================================================
begin;
select tests.onboarding_fixture();
select tests.login('b0000000-0000-4000-8000-000000000016'); -- attendee 06 (interest Healthtech)
select networking.set_my_onboarding_answers('e0000000-0000-4000-8000-000000000001',
  array['a6000000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000003']::uuid[]);
select tests.ok(tests.interests_of('c0000000-0000-4000-8000-000000000006') = array[
    'd1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000005', 'd1000000-0000-4000-8000-000000000011']::uuid[],
  'the chosen options'' tags (Fintech, AI) are added as interests; Healthtech stays');
select tests.ok((select count(*) from networking.onboarding_answers) = 2, 'the attendee reads their own two answers');
select tests.ok(exists (select 1 from networking.onboarding_submissions where attendee_id = 'c0000000-0000-4000-8000-000000000006'),
  'the submission is recorded');

-- Change: Q1 -> Agritech, Q2 -> Payments + Fintech. AI goes; Fintech stays (Q2 still gives it).
select networking.set_my_onboarding_answers('e0000000-0000-4000-8000-000000000001',
  array['a6000000-0000-4000-8000-000000000002', 'a6000000-0000-4000-8000-000000000004', 'a6000000-0000-4000-8000-000000000005']::uuid[]);
select tests.ok(tests.interests_of('c0000000-0000-4000-8000-000000000006') = array[
    'd1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000002',
    'd1000000-0000-4000-8000-000000000005', 'd1000000-0000-4000-8000-000000000013']::uuid[],
  'changed answers: AI is removed, Agritech and Payments added, Fintech kept because another answer gives it');
select tests.ok((select array_agg(option_id order by option_id) from networking.onboarding_answers) = array[
    'a6000000-0000-4000-8000-000000000002', 'a6000000-0000-4000-8000-000000000004', 'a6000000-0000-4000-8000-000000000005']::uuid[],
  'the answers are replaced');

-- Seeks and offers are never touched.
select tests.ok((select count(*) from networking.attendee_tags where attendee_id = 'c0000000-0000-4000-8000-000000000006' and kind = 'seek') = 2,
  'seeks stay as they were');

-- Other attendees cannot read these answers; organizers can.
select tests.login('b0000000-0000-4000-8000-000000000011'); -- attendee 01
select tests.ok((select count(*) from networking.onboarding_answers) = 0
                and (select count(*) from networking.onboarding_submissions) = 0,
  'another attendee cannot read someone''s answers or submission');
select tests.login('b0000000-0000-4000-8000-000000000002'); -- staff
select tests.ok((select count(*) from networking.onboarding_answers where attendee_id = 'c0000000-0000-4000-8000-000000000006') = 3,
  'the event''s staff can read the answers');
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.ok((select count(*) from networking.onboarding_answers) = 0, 'another org cannot read the answers');
rollback;

-- Answers count in matching: attendee 06 (buyer) and attendee 02 (seller, interest Fintech) share an interest.
begin;
select tests.onboarding_fixture();
select tests.ok(not networking._is_match('c0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000002'),
  'before answering, attendee 06 and attendee 02 do not match');
select tests.login('b0000000-0000-4000-8000-000000000016');
select networking.set_my_onboarding_answers('e0000000-0000-4000-8000-000000000001', array['a6000000-0000-4000-8000-000000000001']::uuid[]);
reset role; -- _is_match is internal (not granted to authenticated)
select tests.ok(networking._is_match('c0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000002'),
  'after answering "Payments for retail" (Fintech), they share an interest and match');
rollback;

-- Archived tags are skipped (the answer is kept); a deleted question drops its answers, tags stay.
begin;
select tests.onboarding_fixture();
update networking.tags set archived_at = now() where id = 'd1000000-0000-4000-8000-000000000011'; -- AI
select tests.login('b0000000-0000-4000-8000-000000000016');
select networking.set_my_onboarding_answers('e0000000-0000-4000-8000-000000000001',
  array['a6000000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000003']::uuid[]);
select tests.ok(not ('d1000000-0000-4000-8000-000000000011' = any (tests.interests_of('c0000000-0000-4000-8000-000000000006')))
                and (select count(*) from networking.onboarding_answers) = 2,
  'an option whose tag is archived can be answered but adds no tag');
select tests.login('b0000000-0000-4000-8000-000000000001');
delete from networking.onboarding_questions where id = 'a5000000-0000-4000-8000-000000000001';
select tests.ok((select count(*) from networking.onboarding_answers) = 1
                and not exists (select 1 from networking.onboarding_answers where question_id = 'a5000000-0000-4000-8000-000000000001')
                and 'd1000000-0000-4000-8000-000000000001' = any (tests.interests_of('c0000000-0000-4000-8000-000000000006')),
  'deleting a question removes its answers and options; the interests already given stay');
rollback;

-- At most 10 interests: answers cannot push past the limit (NW010), and nothing is half-saved.
begin;
select tests.onboarding_fixture();
insert into networking.tags (id, event_id, category_id, name) values
  ('d1000000-0000-4000-8000-0000000000e1', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'Extra topic');
insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind)
select 'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006', t.id, 'interest'
from networking.tags t
where t.event_id = 'e0000000-0000-4000-8000-000000000001'
  and t.id not in ('d1000000-0000-4000-8000-000000000005', 'd1000000-0000-4000-8000-000000000001')
order by t.id
limit 9; -- with Healthtech: 10 interests, Fintech not among them
select tests.login('b0000000-0000-4000-8000-000000000016');
select tests.throws($$select networking.set_my_onboarding_answers('e0000000-0000-4000-8000-000000000001',
  array['a6000000-0000-4000-8000-000000000001']::uuid[])$$, 'NW010', 'an answer that would make an 11th interest is refused');
select tests.ok(not exists (select 1 from networking.onboarding_answers) and not exists (select 1 from networking.onboarding_submissions),
  'and nothing of that save is kept');
rollback;

drop function tests.onboarding_fixture();
drop function tests.interests_of(uuid);
