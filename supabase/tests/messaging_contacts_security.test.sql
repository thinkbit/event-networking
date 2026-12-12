-- NET-07-3: messaging & contacts security. Who reads and sends in a thread (only the two people of
-- the meeting; never organizers, staff, platform admins or other attendees), private contact notes,
-- NW005 for unknown and other-event badge codes, badge code randomness, the badge-guess rate limit
-- (NW015), the message rate limit (NW014) and server-side message times, blocks stopping messages
-- both ways at once, and no direct inserts of contacts. Runs after rls_test.sql.
--   Seed: 01 <-> 02 (request 92..01) and 05 <-> 01 (request 92..03) have scheduled meetings; 3
--   messages between 01 and 02. 01 has a contact 02 with a private note. 06 blocked 05. 05 and 10
--   are sponsors. 11 and 12 are invited. Users: b..01 org1 owner, b..02 org1 staff, b..03 org2
--   owner (event 2, draft), b..04 platform admin, b..11..b..22 = attendees 01..12.

\set ON_ERROR_STOP 1
\set QUIET 1

-- Badge codes are private: read them as the superuser before impersonating anyone.
select badge_code as code01 from networking.attendees where id = 'c0000000-0000-4000-8000-000000000001' \gset
select badge_code as code03 from networking.attendees where id = 'c0000000-0000-4000-8000-000000000003' \gset
select badge_code as code04 from networking.attendees where id = 'c0000000-0000-4000-8000-000000000004' \gset
select badge_code as code07 from networking.attendees where id = 'c0000000-0000-4000-8000-000000000007' \gset

-- =============================================================================================
-- 1. Only the two people in a meeting read or send in their thread
-- =============================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.ok((select count(*) from networking.messages
  where 'c0000000-0000-4000-8000-000000000001' in (sender_attendee_id, recipient_attendee_id)
    and 'c0000000-0000-4000-8000-000000000002' in (sender_attendee_id, recipient_attendee_id)) = 3,
  'thread: 01 reads the 3 messages of the 01-02 thread');
select networking.send_message('c0000000-0000-4000-8000-000000000002', 'Sample hello from 01');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02
select tests.ok((select count(*) from networking.messages) = 4, 'thread: 02 reads the same 4 messages, including the new one');
select tests.ok(networking.send_message('c0000000-0000-4000-8000-000000000001', 'Sample reply from 02') is not null,
  'thread: 02 can send to 01');

select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03: an attendee with no meeting with either
select tests.ok((select count(*) from networking.messages) = 0, 'thread: another attendee reads nothing');
select tests.ok((select count(*) from networking.my_message_threads('e0000000-0000-4000-8000-000000000001')) = 0,
  'thread: another attendee has no threads');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000001', 'Hi')$$, 'NW003',
  'thread: another attendee cannot send to 01');
select tests.throws($$insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000002', 'Hi')$$,
  '42501', 'thread: another attendee cannot insert into the thread directly');
select tests.throws($$insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'Forged')$$,
  '42501', 'thread: another attendee cannot send as 01');
with u as (update networking.messages set read_at = now() returning 1)
  select tests.ok((select count(*) from u) = 0, 'thread: another attendee cannot mark the thread read');

select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05: has a meeting with 01, not with 02
select tests.ok((select count(*) from networking.messages
  where 'c0000000-0000-4000-8000-000000000002' in (sender_attendee_id, recipient_attendee_id)) = 0,
  'thread: 05 (a meeting with 01 only) cannot read the 01-02 thread');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000002', 'Hi')$$, 'NW003',
  'thread: 05 cannot send to 02');

select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer (owner of org 1)
select tests.ok((select count(*) from networking.messages) = 0, 'organizer (owner) reads no messages');
select tests.ok((select count(*) from networking.my_message_threads('e0000000-0000-4000-8000-000000000001')) = 0,
  'organizer (owner) has no threads');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000001', 'Hi')$$, 'NW003',
  'organizer (owner) cannot send into a thread');
select tests.throws($$insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'Organizer')$$,
  '42501', 'organizer (owner) cannot insert a message as an attendee');
with u as (update networking.messages set read_at = now() returning 1)
  select tests.ok((select count(*) from u) = 0, 'organizer (owner) cannot mark messages read');

select tests.login('b0000000-0000-4000-8000-000000000002'); -- staff of org 1
select tests.ok((select count(*) from networking.messages) = 0, 'organizer (staff) reads no messages');

select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.ok((select count(*) from networking.messages) = 0, 'platform admin reads no messages');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000001', 'Hi')$$, 'NW003',
  'platform admin cannot send');

select tests.login('b0000000-0000-4000-8000-000000000021'); -- 11, invited (not joined)
select tests.ok((select count(*) from networking.messages) = 0, 'an invited attendee reads no messages');

select tests.login_anon();
select tests.throws($$select count(*) from networking.messages$$, '42501', 'anon cannot read messages');
rollback;

-- An organizer who is ALSO an attendee reads only their own threads, not the event's.
begin;
insert into networking.attendees (id, event_id, user_id, email, name, status)
values ('c0000000-0000-4000-8000-000000000101', 'e0000000-0000-4000-8000-000000000001',
        'b0000000-0000-4000-8000-000000000001', 'organizer-attendee@example.ph', 'Sample Organizer Attendee', 'joined');
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok(networking.is_event_attendee('e0000000-0000-4000-8000-000000000001'), 'the organizer has joined their own event');
select tests.ok((select count(*) from networking.messages) = 0, 'an organizer who is also an attendee still reads no other thread');
rollback;

-- =============================================================================================
-- 2. Contact notes are visible only to the attendee who wrote them
-- =============================================================================================
select id as contact0102 from networking.contacts
where owner_attendee_id = 'c0000000-0000-4000-8000-000000000001' and contact_attendee_id = 'c0000000-0000-4000-8000-000000000002' \gset

begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01, the owner
select tests.ok((select note from networking.contacts where id = :'contact0102') = 'Follow up on sample pricing next week.',
  'notes: the owner reads their note');
select tests.ok((select note from networking.my_contacts('e0000000-0000-4000-8000-000000000001')
  where attendee_id = 'c0000000-0000-4000-8000-000000000002') = 'Follow up on sample pricing next week.',
  'notes: my_contacts returns the owner''s note');

select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02, the person the note is about
select tests.ok((select count(*) from networking.contacts where id = :'contact0102') = 0, 'notes: the saved person cannot read the note');
select tests.ok(not exists (select 1 from networking.my_contacts('e0000000-0000-4000-8000-000000000001')
  where note = 'Follow up on sample pricing next week.'), 'notes: the saved person does not get it through my_contacts');
with u as (update networking.contacts set note = 'Overwritten by 02' where id = :'contact0102' returning 1)
  select tests.ok((select count(*) from u) = 0, 'notes: the saved person cannot change the note');
with d as (delete from networking.contacts where id = :'contact0102' returning 1)
  select tests.ok((select count(*) from d) = 0, 'notes: the saved person cannot delete the contact');

select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03, another attendee
select tests.ok((select count(*) from networking.contacts where id = :'contact0102') = 0, 'notes: another attendee cannot read the note');
with u as (update networking.contacts set note = 'Overwritten by 03' where id = :'contact0102' returning 1)
  select tests.ok((select count(*) from u) = 0, 'notes: another attendee cannot change the note');

select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer
select tests.ok((select count(*) from networking.contacts) = 0, 'notes: an organizer reads no contacts or notes');
select tests.ok((select count(*) from networking.my_contacts('e0000000-0000-4000-8000-000000000001')) = 0,
  'notes: an organizer gets nothing from my_contacts');
with u as (update networking.contacts set note = 'Overwritten by organizer' returning 1)
  select tests.ok((select count(*) from u) = 0, 'notes: an organizer cannot change notes');

select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.ok((select count(*) from networking.contacts) = 0, 'notes: a platform admin reads no contacts or notes');

select tests.login_anon();
select tests.throws($$select count(*) from networking.contacts$$, '42501', 'notes: anon cannot read contacts');

reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.ok((select note from networking.contacts where id = :'contact0102') = 'Follow up on sample pricing next week.',
  'notes: nobody but the owner changed the note');
rollback;

-- =============================================================================================
-- 3. Unknown and other-event badge codes fail with NW005 (and say nothing more)
-- =============================================================================================
begin;
-- An attendee of event 2 (draft, org 2): the account of Sample Attendee 03 joined it too.
insert into networking.attendees (id, event_id, user_id, email, name, status)
values ('c0000000-0000-4000-8000-000000000201', 'e0000000-0000-4000-8000-000000000002',
        'b0000000-0000-4000-8000-000000000013', 'attendee03@example.ph', 'Sample Attendee 03', 'joined');
select badge_code as code_e2 from networking.attendees where id = 'c0000000-0000-4000-8000-000000000201' \gset
select set_config('tests.code_e2', :'code_e2', true);
-- A removed attendee of event 1.
update networking.attendees set status = 'removed' where id = 'c0000000-0000-4000-8000-000000000007';

select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01: event 1 only
select tests.throws($$select networking.save_contact_by_badge('0123456789abcdef0123456789abcdef')$$, 'NW005',
  'badge: a well-formed but unknown code fails with NW005');
select tests.throws(format('select networking.save_contact_by_badge(%L)', upper(:'code03')), 'NW005',
  'badge: codes are exact (upper case of a real code is unknown in the database)');
select tests.throws(format('select networking.save_contact_by_badge(%L)', :'code_e2'), 'NW005',
  'badge: a code from another event (one the caller has not joined) fails with NW005');
select tests.throws(format('select networking.save_contact_by_badge(%L)', :'code07'), 'NW005',
  'badge: a removed attendee''s code fails with NW005');
select tests.ok((select count(*) from networking.contacts where owner_attendee_id = 'c0000000-0000-4000-8000-000000000001') = 1,
  'badge: none of those saved anything (01 still has only the seed contact)');

-- Unknown and other-event codes give exactly the same error (code and text), so nothing leaks.
do $$
declare
  v_unknown text;
  v_other text;
begin
  begin
    perform networking.save_contact_by_badge('fedcba9876543210fedcba9876543210');
  exception when others then
    v_unknown := sqlstate || ': ' || sqlerrm;
  end;
  begin
    perform networking.save_contact_by_badge(current_setting('tests.code_e2'));
  exception when others then
    v_other := sqlstate || ': ' || sqlerrm;
  end;
  perform tests.ok(v_unknown = v_other and v_unknown = 'NW005: unknown badge',
    'badge: unknown and other-event codes answer the same NW005 "unknown badge"');
end;
$$ ;

select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner, not an attendee of event 2
select tests.throws(format('select networking.save_contact_by_badge(%L)', :'code_e2'), 'NW005',
  'badge: an organizer who is not an attendee of the event cannot save by badge (NW005)');

-- Control: the same account that joined event 2 can save from event 2's badge... not its own (NW003),
-- but an event-1 badge works for it in event 1.
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03, joined events 1 and 2
select tests.throws(format('select networking.save_contact_by_badge(%L)', :'code_e2'), 'NW003', 'badge: your own badge is NW003');
select tests.ok(networking.save_contact_by_badge(:'code04') is not null, 'badge: control, a valid code of the caller''s event saves');
rollback;

-- =============================================================================================
-- 4. Badge codes are random and long enough that guessing is impractical
-- =============================================================================================
begin;
select tests.ok((select bool_and(badge_code ~ '^[0-9a-f]{32}$') from networking.attendees), 'badge codes: every code is 32 lowercase hex characters');
select tests.ok((select count(distinct badge_code) = count(*) from networking.attendees), 'badge codes: every code is unique');
select tests.ok(pg_get_functiondef('networking.new_badge_code()'::regprocedure) like '%gen_random_uuid()%',
  'badge codes: new_badge_code() uses gen_random_uuid() (a version 4 UUID from the strong random generator)');
select tests.ok((select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d
  join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
  where d.adrelid = 'networking.attendees'::regclass and a.attname = 'badge_code') like '%new_badge_code()%',
  'badge codes: the column default is new_badge_code()');

create temporary table fresh_codes on commit drop as
  select networking.new_badge_code() as code from generate_series(1, 2000);
select tests.ok((select count(distinct code) from fresh_codes) = 2000, 'badge codes: 2,000 new codes are all different');
select tests.ok((select bool_and(code ~ '^[0-9a-f]{32}$') from fresh_codes), 'badge codes: new codes are 32 lowercase hex characters');
-- Version nibble 4 and variant 8-b: the other 122 bits are random, about 5 x 10^36 possible codes.
select tests.ok((select bool_and(substr(code, 13, 1) = '4' and substr(code, 17, 1) in ('8', '9', 'a', 'b')) from fresh_codes),
  'badge codes: every code is a version 4 UUID (122 random bits)');
select tests.ok((select count(distinct substr(code, 1, 1)) from fresh_codes) = 16
  and (select count(distinct substr(code, 32, 1)) from fresh_codes) = 16,
  'badge codes: the random positions use all 16 hex digits');

-- Nobody but the owner and the organizers reads a badge code, and nobody can choose their own.
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02
select tests.ok((select count(*) from networking.attendees where id = 'c0000000-0000-4000-8000-000000000001') = 0,
  'badge codes: another attendee cannot read 01''s attendee row (and so its badge code)');
select tests.throws($$update networking.attendees set badge_code = repeat('a', 32) where id = 'c0000000-0000-4000-8000-000000000002'$$,
  '42501', 'badge codes: an attendee cannot set their own badge code to something guessable');
rollback;

-- =============================================================================================
-- 5. Wrong badge codes are rate-limited (NW015)
-- =============================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03
select networking.record_badge_failure() from generate_series(1, 9);
select tests.ok((select count(*) from networking.badge_failures) = 9, 'badge limit: the caller sees their own 9 recorded failures');
select tests.throws($$select networking.save_contact_by_badge('0123456789abcdef0123456789abcdef')$$, 'NW005',
  'badge limit: after 9 wrong codes an unknown code is still NW005');
select networking.record_badge_failure();
select tests.throws($$select networking.save_contact_by_badge('0123456789abcdef0123456789abcdef')$$, 'NW015',
  'badge limit: after 10 wrong codes in 15 minutes an unknown code is NW015');
select tests.throws(format('select networking.save_contact_by_badge(%L)', :'code04'), 'NW015',
  'badge limit: ... and so is a valid code, so a guess cannot be confirmed');
select tests.ok((select count(*) from networking.contacts where owner_attendee_id = 'c0000000-0000-4000-8000-000000000003') = 0,
  'badge limit: nothing was saved while limited');

select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02: someone else is not limited
select tests.ok((select count(*) from networking.badge_failures) = 0, 'badge limit: 02 cannot see 03''s failures');
select tests.ok(networking.save_contact_by_badge(:'code04') is not null, 'badge limit: another user is not limited');

-- Failures older than 15 minutes no longer count.
reset role;
select set_config('request.jwt.claim.sub', '', true);
update networking.badge_failures set created_at = now() - interval '16 minutes'
where user_id = 'b0000000-0000-4000-8000-000000000013';
select tests.login('b0000000-0000-4000-8000-000000000013');
select tests.ok(networking.save_contact_by_badge(:'code04') is not null, 'badge limit: after 15 minutes the caller can save again');
rollback;

begin;
-- The limit is per user, across events: 03's account also joined event 2.
insert into networking.attendees (id, event_id, user_id, email, name, status)
values ('c0000000-0000-4000-8000-000000000201', 'e0000000-0000-4000-8000-000000000002',
        'b0000000-0000-4000-8000-000000000013', 'attendee03@example.ph', 'Sample Attendee 03', 'joined');
insert into networking.badge_failures (user_id) select 'b0000000-0000-4000-8000-000000000013' from generate_series(1, 10);
select tests.login('b0000000-0000-4000-8000-000000000013');
select tests.throws(format('select networking.save_contact_by_badge(%L)', :'code04'), 'NW015',
  'badge limit: the limit counts the user, not one attendee row');

-- Rows older than a day are removed when a new failure is recorded.
reset role;
select set_config('request.jwt.claim.sub', '', true);
update networking.badge_failures set created_at = now() - interval '2 days' where user_id = 'b0000000-0000-4000-8000-000000000013';
select tests.login('b0000000-0000-4000-8000-000000000013');
select networking.record_badge_failure();
select tests.ok((select count(*) from networking.badge_failures) = 1, 'badge limit: recording a failure removes rows older than a day');
rollback;

-- Nobody writes badge_failures directly, and the internals are not callable.
begin;
select tests.login('b0000000-0000-4000-8000-000000000013');
select tests.throws($$insert into networking.badge_failures (user_id) values ('b0000000-0000-4000-8000-000000000013')$$, '42501',
  'badge limit: users cannot insert failures directly');
select networking.record_badge_failure();
select tests.throws($$delete from networking.badge_failures$$, '42501', 'badge limit: users cannot delete their failures');
select tests.throws($$update networking.badge_failures set created_at = now() - interval '1 day'$$, '42501',
  'badge limit: users cannot backdate their failures');
select tests.throws($$select networking._badge_failures_recent('b0000000-0000-4000-8000-000000000012')$$, '42501',
  'badge limit: the internal counter cannot be called for another user');
select tests.login_anon();
select tests.throws($$select networking.record_badge_failure()$$, '42501', 'badge limit: anon cannot record failures');
select tests.throws($$select count(*) from networking.badge_failures$$, '42501', 'badge limit: anon cannot read failures');
select tests.throws($$select networking.save_contact_by_badge('0123456789abcdef0123456789abcdef')$$, '42501',
  'badge limit: anon cannot call save_contact_by_badge');
rollback;

-- =============================================================================================
-- 6. Messages are rate-limited per attendee (NW014); times come from the server
-- =============================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.ok((select count(networking.send_message('c0000000-0000-4000-8000-000000000002', 'Sample burst ' || i))
  from generate_series(1, 20) as i) = 20, 'message limit: 20 messages in a minute are sent');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000002', 'Sample number 21')$$, 'NW014',
  'message limit: the 21st message in a minute fails with NW014');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000005', 'Sample to 05')$$, 'NW014',
  'message limit: the limit is per attendee, across all their threads');
select tests.throws($$insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'Direct')$$,
  'NW014', 'message limit: a direct insert is limited too');
select tests.throws($$insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body, created_at)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'Backdated', now() - interval '1 day')$$,
  'NW014', 'message limit: a backdated direct insert cannot get around the limit');

select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 is not limited by 01's messages
select tests.ok(networking.send_message('c0000000-0000-4000-8000-000000000001', 'Sample reply') is not null,
  'message limit: the other person can still send');

select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03 forging 01 learns nothing about 01's rate
select tests.throws($$insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'Forged')$$,
  '42501', 'message limit: a forged sender gets 42501, not NW014');

-- A minute later 01 can send again.
reset role;
select set_config('request.jwt.claim.sub', '', true);
update networking.messages set created_at = created_at - interval '61 seconds'
where sender_attendee_id = 'c0000000-0000-4000-8000-000000000001';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok(networking.send_message('c0000000-0000-4000-8000-000000000002', 'Sample after a minute') is not null,
  'message limit: messages older than a minute no longer count');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body, created_at)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002',
        'Sample from the future', '2099-01-01 00:00+00');
insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body, created_at)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002',
        'Sample from the past', '2000-01-01 00:00+00');
select tests.ok((select created_at from networking.messages where body = 'Sample from the future') = now(),
  'message time: a direct insert cannot date a message in the future (created_at is now())');
select tests.ok((select created_at from networking.messages where body = 'Sample from the past') = now(),
  'message time: ... or in the past');
select tests.ok((select last_at from networking.my_message_threads('e0000000-0000-4000-8000-000000000001')
  where other_attendee_id = 'c0000000-0000-4000-8000-000000000002') = now(),
  'message time: the thread list is not pinned to a date in 2099');
rollback;

begin;
-- Seeds and maintenance scripts (no signed-in user) keep their own times and are not limited.
insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body, created_at)
select 'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002',
       'Sample seed ' || i, now() - interval '30 seconds'
from generate_series(1, 25) as i;
select tests.ok((select count(*) from networking.messages where body like 'Sample seed %' and created_at = now() - interval '30 seconds') = 25,
  'message time: inserts without a signed-in user keep created_at and are not limited');
rollback;

-- =============================================================================================
-- 7. Blocking an attendee stops messages both ways at once
-- =============================================================================================
begin;
-- Before: both may message each other.
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok(networking.can_message('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002'),
  'block: before, 01 may message 02');
select tests.login('b0000000-0000-4000-8000-000000000012');
select tests.ok(networking.can_message('c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001'),
  'block: before, 02 may message 01');

-- 01 blocks 02: in the same transaction, nothing is sent either way.
select tests.login('b0000000-0000-4000-8000-000000000011');
insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000002', 'Hi')$$, 'NW003', 'block: the blocker cannot send (RPC)');
select tests.throws($$insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'Hi')$$,
  '42501', 'block: the blocker cannot send (direct insert)');
select tests.ok(not networking.can_message('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002'),
  'block: can_message is false for the blocker');
select tests.login('b0000000-0000-4000-8000-000000000012');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000001', 'Hi')$$, 'NW003', 'block: the blocked person cannot send (RPC)');
select tests.throws($$insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'Hi')$$,
  '42501', 'block: the blocked person cannot send (direct insert)');
select tests.ok(not networking.can_message('c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001'),
  'block: can_message is false for the blocked person');
select tests.ok(not exists (select 1 from networking.my_message_threads('e0000000-0000-4000-8000-000000000001')
  where other_attendee_id = 'c0000000-0000-4000-8000-000000000001'), 'block: the blocked person no longer lists the thread');
select tests.ok((select status from networking.meetings where request_id = '92000000-0000-4000-8000-000000000001') = 'scheduled',
  'block: the meeting itself is still scheduled, so the block alone stopped the messages');

-- Unblocking opens the thread again (control: the block was the only reason).
select tests.login('b0000000-0000-4000-8000-000000000011');
delete from networking.attendee_blocks
where blocker_attendee_id = 'c0000000-0000-4000-8000-000000000001' and blocked_attendee_id = 'c0000000-0000-4000-8000-000000000002';
select tests.ok(networking.send_message('c0000000-0000-4000-8000-000000000002', 'Sample after unblock') is not null,
  'block: after unblocking, 01 can send again');
select tests.login('b0000000-0000-4000-8000-000000000012');
select tests.ok(networking.send_message('c0000000-0000-4000-8000-000000000001', 'Sample after unblock too') is not null,
  'block: after unblocking, 02 can send again');
rollback;

begin;
-- The other direction: the person who was messaged blocks the sender.
select tests.login('b0000000-0000-4000-8000-000000000012');
insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000001', 'Hi')$$, 'NW003', 'block (reverse): the blocker cannot send');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000002', 'Hi')$$, 'NW003', 'block (reverse): the blocked person cannot send');
select tests.ok(not networking.can_message('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002'),
  'block (reverse): can_message is false for the blocked person');
select tests.ok(networking.send_message('c0000000-0000-4000-8000-000000000005', 'Sample to 05') is not null,
  'block (reverse): other threads of the blocked person are not affected');
rollback;

-- =============================================================================================
-- 8. Contacts cannot be inserted directly (badge RPC and held-meeting trigger only)
-- =============================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03 can see 01 in the directory
select tests.ok(networking.can_see_attendee('c0000000-0000-4000-8000-000000000001'), 'contacts: 03 can see 01 (so the old policy allowed this)');
select tests.throws($$insert into networking.contacts (event_id, owner_attendee_id, contact_attendee_id, source)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'qr')$$,
  '42501', 'contacts: a "scanned" contact cannot be inserted without the badge code');

select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05, a sponsor; 02 is not one of its leads
select tests.ok(networking.can_see_attendee('c0000000-0000-4000-8000-000000000002'), 'contacts: the sponsor can see 02');
select tests.throws($$insert into networking.contacts (event_id, owner_attendee_id, contact_attendee_id, source)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000002', 'qr')$$,
  '42501', 'contacts: a sponsor cannot add a "scanned" lead without the badge code');
select tests.ok(not exists (select 1 from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001')
  where name = 'Sample Attendee 02'), 'contacts: ... so the person is not in the sponsor''s leads');

select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 has a meeting with 01
select tests.throws($$insert into networking.contacts (event_id, owner_attendee_id, contact_attendee_id, source)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'meeting')$$,
  '42501', 'contacts: a "meeting" contact cannot be inserted directly either');

-- The two real ways still work.
select tests.login('b0000000-0000-4000-8000-000000000013');
select tests.ok(networking.save_contact_by_badge(:'code01') is not null, 'contacts: saving by badge still works');
reset role;
select set_config('request.jwt.claim.sub', '', true);
update networking.meetings set status = 'held' where request_id = '92000000-0000-4000-8000-000000000003'; -- 05 + 01
select tests.ok((select count(*) from networking.contacts
  where (owner_attendee_id, contact_attendee_id) in (('c0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000001'),
                                                     ('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005'))) = 2,
  'contacts: a held meeting still adds both contacts');
rollback;
