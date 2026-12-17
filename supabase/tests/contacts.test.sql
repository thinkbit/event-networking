-- NET-07-2: contacts, badge and held meetings. save_contact_by_badge() (no duplicates, notes,
-- blocks, visibility), my_badge_code(), my_contacts() (private notes, no email/badge/user id),
-- contacts added when a meeting is held. Runs after rls_test.sql.
--   Seed: 01 has a contact 02 with a note (source meeting). 01 <-> 02 (request 92..01) and
--   05 <-> 01 (request 92..03) have scheduled meetings. 06 blocked 05. 08 is matches-only, 09 hidden,
--   11 and 12 are invited. Organizer b..01 manages event 1.

\set ON_ERROR_STOP 1
\set QUIET 1

select badge_code as code03 from networking.attendees where id = 'c0000000-0000-4000-8000-000000000003' \gset
select badge_code as code05 from networking.attendees where id = 'c0000000-0000-4000-8000-000000000005' \gset
select badge_code as code06 from networking.attendees where id = 'c0000000-0000-4000-8000-000000000006' \gset
select badge_code as code09 from networking.attendees where id = 'c0000000-0000-4000-8000-000000000009' \gset
select badge_code as code11 from networking.attendees where id = 'c0000000-0000-4000-8000-000000000011' \gset
select badge_code as code01 from networking.attendees where id = 'c0000000-0000-4000-8000-000000000001' \gset
select id as meeting0102 from networking.meetings where request_id = '92000000-0000-4000-8000-000000000001' \gset
select id as meeting0501 from networking.meetings where request_id = '92000000-0000-4000-8000-000000000003' \gset

-- Badge code: only your own.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.ok(networking.my_badge_code('e0000000-0000-4000-8000-000000000001') = :'code01', 'my_badge_code returns the caller''s own badge code');
select tests.ok(networking.my_badge_code('e0000000-0000-4000-8000-000000000002') is null, 'no badge code in an event the caller has not joined');
select tests.login('b0000000-0000-4000-8000-000000000021'); -- 11, invited only
select tests.ok(networking.my_badge_code('e0000000-0000-4000-8000-000000000001') is null, 'an invited attendee has no badge yet');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer
select tests.ok(networking.my_badge_code('e0000000-0000-4000-8000-000000000001') is null, 'an organizer who is not an attendee has no badge');
select tests.login_anon();
select tests.throws($$select networking.my_badge_code('e0000000-0000-4000-8000-000000000001')$$, '42501', 'anon cannot read a badge code');
rollback;

-- Saving by badge: adds the contact, scanning twice does not duplicate and keeps the note.
begin;
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02
select tests.ok(networking.save_contact_by_badge(:'code03') is not null, '02 saves 03 by badge code');
select tests.ok((select count(*) from networking.contacts where owner_attendee_id = 'c0000000-0000-4000-8000-000000000002'
  and contact_attendee_id = 'c0000000-0000-4000-8000-000000000003') = 1, 'the contact exists once');
select networking.save_contact_by_badge(:'code03', 'Met at the sample booth');
select networking.save_contact_by_badge(:'code03');
select tests.ok((select count(*) from networking.contacts where owner_attendee_id = 'c0000000-0000-4000-8000-000000000002'
  and contact_attendee_id = 'c0000000-0000-4000-8000-000000000003') = 1, 'scanning twice does not duplicate');
select tests.ok((select note from networking.contacts where owner_attendee_id = 'c0000000-0000-4000-8000-000000000002'
  and contact_attendee_id = 'c0000000-0000-4000-8000-000000000003') = 'Met at the sample booth', 'a rescan without a note keeps the note');
select tests.ok((select source from networking.contacts where owner_attendee_id = 'c0000000-0000-4000-8000-000000000002'
  and contact_attendee_id = 'c0000000-0000-4000-8000-000000000003') = 'qr', 'the source is qr');
select tests.ok((select count(*) from networking.contacts where owner_attendee_id = 'c0000000-0000-4000-8000-000000000003') = 0,
  'saving someone does not save you for them');
select tests.ok(networking.save_contact_by_badge('  ' || :'code03' || ' ') is not null, 'surrounding spaces are trimmed');
select tests.throws($$select networking.save_contact_by_badge('not-a-real-code')$$, 'NW005', 'an unknown badge is NW005');
select tests.throws($$select networking.save_contact_by_badge('')$$, 'NW005', 'an empty code is NW005');
select tests.throws($$select networking.save_contact_by_badge(null)$$, 'NW005', 'a null code is NW005');
select tests.throws(format('select networking.save_contact_by_badge(%L)', :'code11'), 'NW005', 'an invited (not joined) attendee''s badge is NW005');
select tests.ok(networking.save_contact_by_badge(:'code09') is not null, 'scanning a hidden attendee in person works');
select tests.ok(exists (select 1 from networking.my_contacts('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000009'),
  'a hidden attendee still shows in My contacts');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.throws(format('select networking.save_contact_by_badge(%L)', :'code01'), 'NW003', 'you cannot save your own badge');
select tests.login('b0000000-0000-4000-8000-000000000016'); -- 06 blocked 05
select tests.throws(format('select networking.save_contact_by_badge(%L)', :'code05'), 'NW003', 'a blocker cannot save the blocked person');
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05
select tests.throws(format('select networking.save_contact_by_badge(%L)', :'code06'),
  'NW003', 'the blocked person cannot save the blocker');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer, not an attendee
select tests.throws(format('select networking.save_contact_by_badge(%L)', :'code03'), 'NW005', 'an organizer who is not an attendee cannot save contacts');
select tests.login_anon();
select tests.throws(format('select networking.save_contact_by_badge(%L)', :'code03'), '42501', 'anon cannot save contacts');
rollback;

-- My contacts: private notes, safe columns.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.ok((select count(*) from networking.my_contacts('e0000000-0000-4000-8000-000000000001')) = 1, '01 has one contact');
select tests.ok((select note = 'Follow up on sample pricing next week.' and name = 'Sample Attendee 02' and source = 'meeting'
  from networking.my_contacts('e0000000-0000-4000-8000-000000000001')), 'the contact comes with name, private note and source');
select tests.ok((select not (to_jsonb(c) ?| array['email', 'badge_code', 'user_id', 'bio']) from networking.my_contacts('e0000000-0000-4000-8000-000000000001') c limit 1),
  'my_contacts never returns email, badge code, user id or bio');
update networking.contacts set note = 'Updated note' where owner_attendee_id = 'c0000000-0000-4000-8000-000000000001';
select tests.ok((select note from networking.my_contacts('e0000000-0000-4000-8000-000000000001')) = 'Updated note', 'the owner can edit their note');
update networking.contacts set note = null where owner_attendee_id = 'c0000000-0000-4000-8000-000000000001';
select tests.ok((select note is null from networking.my_contacts('e0000000-0000-4000-8000-000000000001')), 'the owner can clear their note');
select tests.throws($$update networking.contacts set note = repeat('a', 2001) where owner_attendee_id = 'c0000000-0000-4000-8000-000000000001'$$,
  '23514', 'a note is at most 2,000 characters');
select tests.throws($$update networking.contacts set contact_attendee_id = 'c0000000-0000-4000-8000-000000000003' where owner_attendee_id = 'c0000000-0000-4000-8000-000000000001'$$,
  '42501', 'only the note of a contact can change');
select tests.ok((select count(*) from networking.my_contacts('e0000000-0000-4000-8000-000000000002')) = 0, 'another event returns nothing');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02: the contact, not the owner
select tests.ok((select count(*) from networking.contacts) = 0, 'the person who was saved cannot read the contact row or its note');
select tests.ok((select count(*) from networking.my_contacts('e0000000-0000-4000-8000-000000000001')) = 0, 'and has no contacts of their own');
with u as (update networking.contacts set note = 'Hijacked' returning 1) select tests.ok((select count(*) from u) = 0, 'nobody else can edit the note');
with d as (delete from networking.contacts returning 1) select tests.ok((select count(*) from d) = 0, 'nobody else can delete the contact');
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer
select tests.ok((select count(*) from networking.contacts) = 0, 'organizers cannot read contacts');
select tests.ok((select count(*) from networking.my_contacts('e0000000-0000-4000-8000-000000000001')) = 0, 'organizers have no contacts list');
select tests.login('b0000000-0000-4000-8000-000000000004'); -- platform admin
select tests.ok((select count(*) from networking.contacts) = 0, 'platform admins cannot read contacts');
select tests.login_anon();
select tests.throws($$select * from networking.my_contacts('e0000000-0000-4000-8000-000000000001')$$, '42501', 'anon cannot read My contacts');
rollback;

-- Blocked or removed people leave the list.
begin;
select tests.login('b0000000-0000-4000-8000-000000000011');
insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002');
select tests.ok((select count(*) from networking.my_contacts('e0000000-0000-4000-8000-000000000001')) = 0, 'a blocked contact leaves My contacts');
rollback;
begin;
update networking.attendees set status = 'removed' where id = 'c0000000-0000-4000-8000-000000000002';
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.my_contacts('e0000000-0000-4000-8000-000000000001')) = 0, 'a removed attendee leaves My contacts');
rollback;

-- A held meeting adds both people as contacts; an existing note is kept.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- organizer
select networking.mark_meeting_outcome(:'meeting0501', 'no_show');
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05
select tests.ok((select count(*) from networking.my_contacts('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000001') = 0,
  'a no-show does not add the other person to 05''s contacts');
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.mark_meeting_outcome(:'meeting0501', 'held');
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05
select tests.ok((select count(*) = 1 and bool_and(source = 'meeting' and note is null)
  from networking.my_contacts('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000001'),
  'a held meeting adds the other person to 05''s contacts');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.ok(exists (select 1 from networking.my_contacts('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000005' and source = 'meeting'),
  'and adds 05 to 01''s contacts');
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.mark_meeting_outcome(:'meeting0501', 'no_show');
select networking.mark_meeting_outcome(:'meeting0501', 'held');
select tests.login('b0000000-0000-4000-8000-000000000011');
select tests.ok((select count(*) from networking.my_contacts('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000005') = 1,
  'marking held again does not duplicate the contact');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.mark_meeting_outcome(:'meeting0102', 'held');
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01 already had 02 with a note
select tests.ok((select count(*) = 1 and bool_and(note = 'Follow up on sample pricing next week.')
  from networking.my_contacts('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000002'),
  'an existing contact and its note survive a held meeting');
select tests.login('b0000000-0000-4000-8000-000000000012'); -- 02
select tests.ok(exists (select 1 from networking.my_contacts('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000001' and source = 'meeting'),
  'the other side gets the contact');
rollback;

begin;
-- A block between the two keeps the held meeting from adding contacts.
insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id)
  values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000001');
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.mark_meeting_outcome(:'meeting0501', 'held');
-- Read the table itself (organizers cannot read contacts, so a count as the organizer would always be 0).
reset role;
select tests.ok(not exists (select 1 from networking.contacts
  where (owner_attendee_id = 'c0000000-0000-4000-8000-000000000001' and contact_attendee_id = 'c0000000-0000-4000-8000-000000000005')
     or (owner_attendee_id = 'c0000000-0000-4000-8000-000000000005' and contact_attendee_id = 'c0000000-0000-4000-8000-000000000001')),
  'a held meeting between blocked people adds no contacts');
rollback;

-- Control for the check above: without the block the same meeting adds both contacts.
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.mark_meeting_outcome(:'meeting0501', 'held');
reset role;
select tests.ok((select count(*) from networking.contacts
  where (owner_attendee_id = 'c0000000-0000-4000-8000-000000000001' and contact_attendee_id = 'c0000000-0000-4000-8000-000000000005')
     or (owner_attendee_id = 'c0000000-0000-4000-8000-000000000005' and contact_attendee_id = 'c0000000-0000-4000-8000-000000000001')) = 2,
  'without a block the same held meeting adds both contacts (control)');
rollback;

-- A scan after a meeting still counts as a scan (sponsor leads read source 'qr').
begin;
-- Meeting held first (saves a 'meeting' contact for both), then 05 scans 01's badge.
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.mark_meeting_outcome(:'meeting0501', 'held');
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05
select tests.ok((select source from networking.my_contacts('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000001') = 'meeting',
  'before the scan the contact from the held meeting has source meeting');
select networking.save_contact_by_badge(:'code01', 'Scanned at the booth');
select tests.ok((select source from networking.my_contacts('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000001') = 'qr',
  'scanning after a held meeting makes the contact a scanned one (source qr)');
select tests.ok((select count(*) from networking.my_contacts('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000001') = 1,
  '... and it is still one contact, not two');
select networking.save_contact_by_badge(:'code01'); -- a repeat scan without a note
select tests.ok((select note from networking.my_contacts('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000001') = 'Scanned at the booth',
  'a repeat scan keeps the note');
select tests.ok((select source from networking.my_contacts('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000001') = 'qr',
  'a repeat scan keeps source qr');
-- The other side is not touched by 05 scanning.
select tests.login('b0000000-0000-4000-8000-000000000011'); -- 01
select tests.ok((select source from networking.my_contacts('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000005') = 'meeting',
  'the other person''s contact stays a meeting contact');
-- What the sponsor-leads report sees: met and scanned is "both".
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select met_via from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')
                 where name = 'Sample Attendee 01') = 'both',
  'sponsor leads: held meeting then scan is reported as both');
rollback;

begin;
-- Scan first, meeting held later: the scanned contact stays a scanned one.
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05
select networking.save_contact_by_badge(:'code01');
select tests.login('b0000000-0000-4000-8000-000000000001');
select networking.mark_meeting_outcome(:'meeting0501', 'held');
select tests.login('b0000000-0000-4000-8000-000000000015');
select tests.ok((select source from networking.my_contacts('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000001') = 'qr',
  'a held meeting after a scan leaves the contact as qr');
select tests.ok((select count(*) from networking.my_contacts('e0000000-0000-4000-8000-000000000001') where attendee_id = 'c0000000-0000-4000-8000-000000000001') = 1,
  '... still one contact');
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select met_via from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')
                 where name = 'Sample Attendee 01') = 'both',
  'sponsor leads: scan then held meeting is reported as both');
rollback;

begin;
-- The source column is still not editable by users; only the scan function changes it.
select tests.login('b0000000-0000-4000-8000-000000000015'); -- 05
select networking.save_contact_by_badge(:'code01');
select tests.throws($$update networking.contacts set source = 'meeting'
  where owner_attendee_id = 'c0000000-0000-4000-8000-000000000005' and contact_attendee_id = 'c0000000-0000-4000-8000-000000000001'$$,
  '42501', 'a user cannot change a contact''s source directly');
rollback;
