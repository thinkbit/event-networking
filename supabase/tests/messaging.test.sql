-- NET-07-1: messaging core. send_message() (sender from the session, NW003 for every not-allowed
-- case, 1-1,000 characters), the thread list my_message_threads() (last message, unread count,
-- newest first, can_send), marking read, privacy. Runs after rls_test.sql.
--   Seed: 01 <-> 02 and 05 <-> 01 have accepted meetings; 3 sample messages between 01 and 02, the
--   last one (from 02 to 01) unread. 04 has no meeting with 01. 06 blocked 05. 11 and 12 are invited.

\set ON_ERROR_STOP 1
\set QUIET 1

-- Sending: sender comes from the session, the body is stored trimmed, both people see it.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.ok(networking.send_message('c0000000-0000-4000-8000-000000000002', E'  Hello\r\nthere  ') is not null,
  'send_message returns the new message id');
select tests.ok((select body from networking.messages where sender_attendee_id = 'c0000000-0000-4000-8000-000000000001'
    and recipient_attendee_id = 'c0000000-0000-4000-8000-000000000002' order by created_at desc, id desc limit 1) = E'Hello\nthere',
  'the body is trimmed and CRLF becomes LF');
select tests.ok((select read_at is null from networking.messages where body = E'Hello\nthere'), 'a new message is unread');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02
select tests.ok((select count(*) from networking.messages where body = E'Hello\nthere' and recipient_attendee_id = 'c0000000-0000-4000-8000-000000000002') = 1,
  'the recipient sees the message');
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03, not in the thread
select tests.ok((select count(*) from networking.messages) = 0, 'a third attendee sees no messages');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000002', 'Hi')$$, 'NW003',
  'a third attendee cannot message 02 without a meeting');
rollback;

-- Not allowed: always NW003, whatever the reason.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000004', 'Hi')$$, 'NW003',
  'no accepted meeting with 04: sending fails with NW003');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000001', 'Hi')$$, 'NW003', 'cannot message yourself');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-0000000000ff', 'Hi')$$, 'NW003', 'an unknown recipient is NW003, not "not found"');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000011', 'Hi')$$, 'NW003', 'an invited (not joined) attendee cannot be messaged');
select tests.throws($$select networking.send_message(null, 'Hi')$$, 'NW003', 'a null recipient is NW003');
rollback;

begin;
select tests.login_anon();
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000002', 'Hi')$$, '42501', 'anon cannot execute send_message');
select tests.throws($$select * from networking.my_message_threads('e0000000-0000-4000-8000-000000000001')$$, '42501', 'anon cannot execute my_message_threads');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000002', 'Hi')$$, 'NW003', 'an organizer who is not an attendee cannot send');
select tests.ok((select count(*) from networking.my_message_threads('e0000000-0000-4000-8000-000000000001')) = 0, 'an organizer has no threads and reads no messages');
rollback;

-- A cancelled meeting closes the thread for sending; the history stays readable; people with no
-- messages and no live meeting leave the list.
begin;
update networking.meetings set status = 'cancelled' where request_id = '92000000-0000-4000-8000-000000000001';
update networking.meetings set status = 'cancelled' where request_id = '92000000-0000-4000-8000-000000000003';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000002', 'Still there?')$$, 'NW003',
  'sending fails with NW003 once the only meeting is cancelled');
select tests.ok((select count(*) from networking.my_message_threads('e0000000-0000-4000-8000-000000000001')) = 1,
  'only the thread with history stays listed');
select tests.ok((select can_send = false and last_body is not null from networking.my_message_threads('e0000000-0000-4000-8000-000000000001')),
  'it is read-only (can_send false) and keeps its last message');
rollback;

-- Blocks hide the thread both ways and stop sending.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000002', 'Hi')$$, 'NW003', 'the blocker cannot message the blocked person');
select tests.ok((select count(*) from networking.my_message_threads('e0000000-0000-4000-8000-000000000001') where other_attendee_id = 'c0000000-0000-4000-8000-000000000002') = 0,
  'the blocker no longer lists the blocked person');
select tests.login('b0000000-0000-4000-8000-000000000012');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000001', 'Hi')$$, 'NW003', 'the blocked person cannot message the blocker');
select tests.ok((select count(*) from networking.my_message_threads('e0000000-0000-4000-8000-000000000001') where other_attendee_id = 'c0000000-0000-4000-8000-000000000001') = 0,
  'the blocked person no longer lists the blocker');
rollback;

-- Length: 1 to 1,000 characters (code points), checked in send_message and in the table.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000002', '')$$, '23514', 'an empty message is rejected');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000002', E'  \n\t ')$$, '23514', 'a whitespace-only message is rejected');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000002', null)$$, '23514', 'a null body is rejected');
select tests.ok(networking.send_message('c0000000-0000-4000-8000-000000000002', repeat('a', 1000)) is not null, 'exactly 1,000 characters is accepted');
select tests.ok(networking.send_message('c0000000-0000-4000-8000-000000000002', repeat(U&'\+01F600', 1000)) is not null,
  '1,000 emoji (1,000 characters) are accepted');
select tests.throws($$select networking.send_message('c0000000-0000-4000-8000-000000000002', repeat('a', 1001))$$, '23514', '1,001 characters are rejected');
select tests.throws($$insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', repeat('a', 1001))$$,
  '23514', 'the table also refuses more than 1,000 characters');
rollback;

-- Thread list: last message, unread count, newest first, people without messages last.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.ok((select count(*) from networking.my_message_threads('e0000000-0000-4000-8000-000000000001')) = 2,
  '01 has two threads: 02 (messages) and 05 (meeting only)');
select tests.ok((select other_attendee_id from networking.my_message_threads('e0000000-0000-4000-8000-000000000001') limit 1) = 'c0000000-0000-4000-8000-000000000002',
  'the thread with messages comes first');
select tests.ok((select last_body = 'Perfect, I will prepare a sample pricing sheet.' and last_from_me = false and unread_count = 1 and can_send
  from networking.my_message_threads('e0000000-0000-4000-8000-000000000001') where other_attendee_id = 'c0000000-0000-4000-8000-000000000002'),
  'last message, who sent it, unread count 1 and can_send');
select tests.ok((select last_body is null and last_at is null and unread_count = 0 and can_send
  from networking.my_message_threads('e0000000-0000-4000-8000-000000000001') where other_attendee_id = 'c0000000-0000-4000-8000-000000000005'),
  'a meeting partner without messages is listed with no last message');
select tests.ok(not exists (select 1 from networking.my_message_threads('e0000000-0000-4000-8000-000000000001') where other_attendee_id = 'c0000000-0000-4000-8000-000000000004'),
  'people with no meeting and no messages are not listed');

-- A newer message in the 05 thread moves it to the top.
select networking.send_message('c0000000-0000-4000-8000-000000000005', 'Hello 05');
select tests.ok((select other_attendee_id from networking.my_message_threads('e0000000-0000-4000-8000-000000000001') limit 1) = 'c0000000-0000-4000-8000-000000000005',
  'newest message first');
select tests.ok((select last_from_me and unread_count = 0 from networking.my_message_threads('e0000000-0000-4000-8000-000000000001') limit 1),
  'my own message is not unread for me');

-- The recipient counts it as unread, and opening the thread (update read_at) drops the count.
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05
select tests.ok((select unread_count from networking.my_message_threads('e0000000-0000-4000-8000-000000000001') where other_attendee_id = 'c0000000-0000-4000-8000-000000000001') = 1,
  'the recipient has 1 unread');
update networking.messages set read_at = now()
  where recipient_attendee_id = 'c0000000-0000-4000-8000-000000000005' and sender_attendee_id = 'c0000000-0000-4000-8000-000000000001' and read_at is null;
select tests.ok((select unread_count from networking.my_message_threads('e0000000-0000-4000-8000-000000000001') where other_attendee_id = 'c0000000-0000-4000-8000-000000000001') = 0,
  'marking the thread read drops the unread count to 0');

-- Only the recipient can mark read: the sender's update touches no rows.
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02 sends to 01
select networking.send_message('c0000000-0000-4000-8000-000000000001', 'Ping');
select tests.ok((select count(*) from networking.messages where read_at is null and sender_attendee_id = 'c0000000-0000-4000-8000-000000000002') = 2,
  '02 has two unread messages for 01 (seed + new)');
with u as (update networking.messages set read_at = now() where sender_attendee_id = 'c0000000-0000-4000-8000-000000000002' returning 1)
  select tests.ok((select count(*) from u) = 0, 'a sender cannot mark their own messages read');
rollback;

-- Not joined (invited) or someone with no meetings: empty list.
begin;
select tests.login('b0000000-0000-4000-8000-000000000021'); -- 11, invited only
select tests.ok((select count(*) from networking.my_message_threads('e0000000-0000-4000-8000-000000000001')) = 0, 'an invited attendee has no threads');
select tests.login('b0000000-0000-4000-8000-000000000013'); -- 03
select tests.ok((select count(*) from networking.my_message_threads('e0000000-0000-4000-8000-000000000001')) = 0, 'an attendee with no meetings has no threads');
select tests.ok((select count(*) from networking.my_message_threads('e0000000-0000-4000-8000-000000000002')) = 0, 'another event returns nothing');
rollback;
