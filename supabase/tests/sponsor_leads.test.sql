-- NET-08-5: sponsor lead reports. Who can read which sponsor's leads, what counts as a lead, and
-- that a note reaches a report only when the sponsor shared it. Runs after rls_test.sql (reuses the
-- tests.* helpers) against supabase/seed.sql; every section is rolled back.
--
-- Seed facts (event 1 = e...01, org 1; event 2 = e...02, org 2):
--   groups: Buyer, Seller, Sponsor, Speaker. Sponsors: Sample Attendee 05 (c...05, user b...15) and
--   Sample Attendee 10 (c...10, user b...20). Attendee 01 (c...01, user b...11) is a Buyer.
--   Contacts (source qr): 05 -> 03 (note shared), 05 -> 04 (note NOT shared), 10 -> 06 (no note).
--   Meeting 05 + 01 on Dec 10 09:30 is scheduled (not held).
--   Users: b...01 org 1 owner, b...02 org 1 staff, b...03 org 2 owner, b...04 platform admin.

\set ON_ERROR_STOP 1
\set QUIET 1

-- ==========================================================================================
-- 1. What a lead is: scanned or held meeting; a scheduled meeting is not a lead
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001'); -- org 1 owner

select tests.ok((select count(*) from networking.sponsor_lead_summary('e0000000-0000-4000-8000-000000000001')) = 2,
  'the summary lists the two sponsors of the event');
select tests.ok((select leads from networking.sponsor_lead_summary('e0000000-0000-4000-8000-000000000001')
                 where sponsor_id = 'c0000000-0000-4000-8000-000000000005') = 2,
  'sponsor 05 has 2 leads: the two people they scanned');
select tests.ok((select scanned = 2 and met = 0 and shared_notes = 1 from networking.sponsor_lead_summary('e0000000-0000-4000-8000-000000000001')
                 where sponsor_id = 'c0000000-0000-4000-8000-000000000005'),
  '... 2 scanned, 0 met (the scheduled meeting with 01 is not a lead), 1 shared note');
select tests.ok((select leads = 1 and shared_notes = 0 from networking.sponsor_lead_summary('e0000000-0000-4000-8000-000000000001')
                 where sponsor_id = 'c0000000-0000-4000-8000-000000000010'),
  'sponsor 10 has 1 lead (scanned) and no shared note');
select tests.ok((select count(*) from networking.sponsor_lead_summary('e0000000-0000-4000-8000-000000000001')
                 where sponsor_id = 'c0000000-0000-4000-8000-000000000001') = 0,
  'a Buyer is not listed as a sponsor');

select tests.ok((select count(*) from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')) = 2,
  'the report of sponsor 05 has 2 rows');
select tests.ok((select string_agg(name || '/' || met_via, ',' order by name)
                 from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005'))
                = 'Sample Attendee 03/scanned,Sample Attendee 04/scanned',
  '... Sample Attendee 03 and 04, both scanned');
select tests.ok((select total from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', 1, 0)) = 2,
  'a page of 1 still reports the total of 2');
select tests.ok((select count(*) from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', 1, 1)) = 1,
  '... and the second page has the other row');
select tests.ok((select count(*) from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', 0, 5000)) = 0,
  'a page past the end is empty (limit 0 is clamped to 1, offset beyond the rows)');
rollback;

begin;
-- A held meeting makes the other person a lead; scanned AND met is "both"; cancelled is not a lead.
update networking.meetings set status = 'held'
where request_id = '92000000-0000-4000-8000-000000000003'; -- Sponsor 05 + Attendee 01
insert into networking.contacts (event_id, owner_attendee_id, contact_attendee_id, note, source)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000003', null, 'qr')
on conflict (owner_attendee_id, contact_attendee_id) do nothing;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select leads from networking.sponsor_lead_summary('e0000000-0000-4000-8000-000000000001')
                 where sponsor_id = 'c0000000-0000-4000-8000-000000000005') = 3,
  'once the meeting with Sample Attendee 01 is held, 01 is a third lead');
select tests.ok((select met_via from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')
                 where name = 'Sample Attendee 01') = 'meeting',
  '... how met: "meeting" (held, not scanned)');
rollback;

begin;
update networking.meetings set status = 'no_show' where request_id = '92000000-0000-4000-8000-000000000003';
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')
                 where name = 'Sample Attendee 01') = 0,
  'a no-show meeting is not a lead');
rollback;

begin;
-- Both ways at once: 05 scanned 01 and also held a meeting with them. The scan comes first: marking a
-- meeting held saves the pair as a 'meeting' contact itself (NET-07-2) and a pair has one contact row,
-- so a scan after the meeting would be a duplicate; the held meeting keeps the existing scanned contact.
insert into networking.contacts (event_id, owner_attendee_id, contact_attendee_id, note, source)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000001', null, 'qr');
update networking.meetings set status = 'held' where request_id = '92000000-0000-4000-8000-000000000003';
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select met_via from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')
                 where name = 'Sample Attendee 01') = 'both',
  'scanned and met is "both", and the person appears once');
select tests.ok((select count(*) from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')) = 3,
  '... so the sponsor has 3 leads, not 4');
rollback;

begin;
-- A block either way removes the lead (the lead blocked the sponsor).
insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000005');
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')) = 1,
  'someone who blocked the sponsor is no longer in the report');
rollback;

-- ==========================================================================================
-- 2. Notes: only when the sponsor chose to share them
-- ==========================================================================================
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select shared_note from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')
                 where name = 'Sample Attendee 03') = 'Interested in sample cloud credits; send the pricing sheet.',
  'a shared note is in the report');
select tests.ok((select shared_note from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')
                 where name = 'Sample Attendee 04') is null,
  'a note the sponsor did not share is NOT in the report');
select tests.ok(not exists (
  select 1 from networking.export_sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005') e
  where e.shared_note ilike '%budget%'),
  '... nor in the export (the private note text never leaves the contact)');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000015'); -- sponsor 05
update networking.contacts set note = 'A new sample note.'
where owner_attendee_id = 'c0000000-0000-4000-8000-000000000005' and contact_attendee_id = 'c0000000-0000-4000-8000-000000000003';
select tests.ok((select note_shared from networking.contacts
                 where owner_attendee_id = 'c0000000-0000-4000-8000-000000000005' and contact_attendee_id = 'c0000000-0000-4000-8000-000000000003') = false,
  'changing the text of a shared note turns sharing off again');
select tests.ok((select shared_note from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001') where name = 'Sample Attendee 03') is null,
  '... so the new text is not in the report');
update networking.contacts set note_shared = true
where owner_attendee_id = 'c0000000-0000-4000-8000-000000000005' and contact_attendee_id = 'c0000000-0000-4000-8000-000000000003';
select tests.ok((select shared_note from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001') where name = 'Sample Attendee 03') = 'A new sample note.',
  'the sponsor shares it again: now it is in the report');
update networking.contacts set note = '   '
where owner_attendee_id = 'c0000000-0000-4000-8000-000000000005' and contact_attendee_id = 'c0000000-0000-4000-8000-000000000003';
select tests.ok((select note_shared from networking.contacts
                 where owner_attendee_id = 'c0000000-0000-4000-8000-000000000005' and contact_attendee_id = 'c0000000-0000-4000-8000-000000000003') = false,
  'an empty note is never shared');
select tests.ok((select shared_note from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001') where name = 'Sample Attendee 03') is null,
  '... and the report shows no note');
-- only the owner decides
reset role;
select tests.login('b0000000-0000-4000-8000-000000000016'); -- Sample Attendee 06
with u as (update networking.contacts set note_shared = true
           where owner_attendee_id = 'c0000000-0000-4000-8000-000000000005' returning 1)
select tests.ok((select count(*) from u) = 0, 'another attendee cannot change whether a sponsor shares a note');
select tests.ok((select count(*) from networking.contacts where owner_attendee_id = 'c0000000-0000-4000-8000-000000000005') = 0,
  '... and cannot read the sponsor''s contacts at all');
rollback;

select badge_code as badge03 from networking.attendees where id = 'c0000000-0000-4000-8000-000000000003' \gset

begin;
-- Saving the same contact again with a new note (QR scan) also turns sharing off.
select tests.login('b0000000-0000-4000-8000-000000000015');
select networking.save_contact_by_badge(:'badge03', 'Second scan note.');
select tests.ok((select note = 'Second scan note.' and note_shared = false from networking.contacts
                 where owner_attendee_id = 'c0000000-0000-4000-8000-000000000005' and contact_attendee_id = 'c0000000-0000-4000-8000-000000000003'),
  'a second scan with a new note replaces the note and sharing is off until the sponsor shares it');
rollback;

-- ==========================================================================================
-- 3. Who can read each sponsor's leads
-- ==========================================================================================
-- 3a. Organizer of another organization
begin;
select tests.login('b0000000-0000-4000-8000-000000000003'); -- org 2 owner
select tests.throws($$select * from networking.sponsor_lead_summary('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  'org 2 owner cannot list the sponsors of event 1');
select tests.throws($$select * from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')$$, 'NW003',
  '... nor read a sponsor''s leads');
select tests.throws($$select * from networking.export_sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')$$, 'NW003',
  '... nor export them');
select tests.throws($$select * from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  '... and "my own leads" is refused too: they are not an attendee of event 1');
reset role;
select tests.ok((select count(*) from networking.audit_log where action = 'export.sponsor_leads') = 0,
  'refused attempts wrote no audit row');
rollback;

-- 3b. Staff of the organization: view, not export
begin;
select tests.login('b0000000-0000-4000-8000-000000000002'); -- org 1 staff
select tests.ok((select count(*) from networking.sponsor_lead_summary('e0000000-0000-4000-8000-000000000001')) = 2,
  'org staff can list the sponsors');
select tests.ok((select count(*) from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')) = 2,
  '... and open a sponsor''s report');
select tests.throws($$select * from networking.export_sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')$$, 'NW003',
  '... but cannot download the CSV (owners and admins only, like every export)');
rollback;

-- 3c. Owner: view and export, one audit row per export
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from networking.export_sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')) = 2,
  'the org owner exports the 2 leads of sponsor 05');
select tests.ok((select count(*) from networking.export_sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', 1, 1)) = 1,
  '... a later page returns its rows');
reset role;
select tests.ok((select count(*) from networking.audit_log where action = 'export.sponsor_leads') = 1,
  'one export (first page and a later page) wrote exactly one audit row');
select tests.ok((select after->>'rows' = '2' and after->>'shared_notes' = '1' and after->>'by' = 'organizer'
                 from networking.audit_log where action = 'export.sponsor_leads'),
  '... with the row count, the shared-note count and who exported, and no names or notes');
select tests.ok((select target_id from networking.audit_log where action = 'export.sponsor_leads') = 'c0000000-0000-4000-8000-000000000005',
  '... pointing at the sponsor');
rollback;

begin;
-- The columns the RPCs return: never an email, badge code or user id.
select tests.ok(not exists (
  select 1 from pg_proc p, unnest(p.proargnames) as n(arg)
  where p.pronamespace = 'networking'::regnamespace
    and p.proname in ('sponsor_leads', 'sponsor_lead_summary', 'export_sponsor_leads')
    and (n.arg ilike '%mail%' or n.arg ilike '%badge%' or n.arg ilike '%user%')),
  'no sponsor-lead function returns an email, badge code or user id column');
rollback;

-- 3d. Platform admin: read-only operator, no lead data
begin;
select tests.login('b0000000-0000-4000-8000-000000000004');
select tests.throws($$select * from networking.sponsor_lead_summary('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  'a platform admin without an org role cannot list sponsors');
select tests.throws($$select * from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')$$, 'NW003',
  '... nor read leads');
select tests.throws($$select * from networking.export_sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')$$, 'NW003',
  '... nor export them');
rollback;

-- 3e. An attendee who is not a sponsor
begin;
select tests.login('b0000000-0000-4000-8000-000000000011'); -- Sample Attendee 01, a Buyer
select tests.throws($$select * from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  'a buyer has no lead report of their own');
select tests.throws($$select * from networking.export_sponsor_leads('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  '... and no lead export');
select tests.throws($$select * from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')$$, 'NW003',
  'a buyer cannot read a sponsor''s leads');
select tests.throws($$select * from networking.export_sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')$$, 'NW003',
  '... nor export them');
select tests.throws($$select * from networking.sponsor_lead_summary('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  '... nor list the sponsors');
rollback;

-- 3f. A sponsor: their own leads, nobody else's
begin;
select tests.login('b0000000-0000-4000-8000-000000000015'); -- sponsor 05
select tests.ok((select count(*) from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001')) = 2,
  'sponsor 05 reads their own 2 leads ("me" = no sponsor argument)');
select tests.ok((select count(*) from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')) = 2,
  '... also when they pass their own attendee id');
select tests.ok((select count(*) from networking.export_sponsor_leads('e0000000-0000-4000-8000-000000000001')) = 2,
  'sponsor 05 downloads their own leads');
select tests.throws($$select * from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000010')$$, 'NW003',
  'sponsor 05 cannot read the leads of sponsor 10');
select tests.throws($$select * from networking.export_sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000010')$$, 'NW003',
  '... nor download them');
select tests.throws($$select * from networking.sponsor_lead_summary('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  '... nor list all sponsors (organizers only)');
reset role;
select tests.ok((select after->>'by' = 'sponsor' and after->>'rows' = '2'
                 from networking.audit_log where action = 'export.sponsor_leads'),
  'the sponsor''s own download is logged too, as a sponsor download');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000020'); -- sponsor 10
select tests.ok((select count(*) from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001')) = 1,
  'sponsor 10 sees only their own 1 lead');
select tests.ok((select name from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001')) = 'Sample Attendee 06',
  '... Sample Attendee 06, not anyone from sponsor 05''s list');
rollback;

-- 3g. Not signed in, and the helpers behind the RPCs
begin;
select tests.login_anon();
select tests.throws($$select * from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')$$, '42501',
  'anon cannot call sponsor_leads');
select tests.throws($$select * from networking.export_sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')$$, '42501',
  '... nor export_sponsor_leads');
select tests.throws($$select * from networking.sponsor_lead_summary('e0000000-0000-4000-8000-000000000001')$$, '42501',
  '... nor sponsor_lead_summary');
rollback;

begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$select * from networking._sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')$$, '42501',
  'the internal lead query is not callable by clients (it takes any attendee)');
select tests.throws($$select networking._sponsor_leads_access('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', false)$$, '42501',
  '... nor the internal access check');
rollback;

-- 3h. Bad targets
begin;
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.throws($$select * from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001')$$, '22023',
  'an organizer asking for an attendee who is not a sponsor gets a plain error');
select tests.throws($$select * from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000000')$$, '22023',
  '... and so does an unknown id');
select tests.throws($$select * from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  'an organizer who is not an attendee has no "own" report');
select tests.throws($$select * from networking.sponsor_leads('e0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000005')$$, 'NW003',
  'event 2 belongs to another organization: refused');
select tests.throws($$select * from networking.sponsor_leads('00000000-0000-4000-8000-000000000000', 'c0000000-0000-4000-8000-000000000005')$$, 'NW003',
  'an unknown event is refused');
rollback;

-- ==========================================================================================
-- 4. What "sponsor or exhibitor" means
-- ==========================================================================================
begin;
select tests.ok(networking._is_sponsor_group('Sponsor') and networking._is_sponsor_group(' EXHIBITOR ')
                and networking._is_sponsor_group('sponsors') and networking._is_sponsor_group('Exhibitors'),
  'Sponsor(s) and Exhibitor(s) in any case count');
select tests.ok(not networking._is_sponsor_group('Buyer') and not networking._is_sponsor_group('Gold Partners')
                and not networking._is_sponsor_group('') and not networking._is_sponsor_group(null),
  'other groups, an empty name and no group do not');
update networking.attendee_groups set name = 'Exhibitors' where id = 'f0000000-0000-4000-8000-000000000003';
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from networking.sponsor_lead_summary('e0000000-0000-4000-8000-000000000001')) = 2,
  'renaming the group to Exhibitors keeps both sponsors');
reset role;
update networking.attendee_groups set name = 'Gold Partners' where id = 'f0000000-0000-4000-8000-000000000003';
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from networking.sponsor_lead_summary('e0000000-0000-4000-8000-000000000001')) = 0,
  'a group with another name is not a sponsor group: nobody is listed');
select tests.throws($$select * from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005')$$, '22023',
  '... and the old sponsor is no longer a valid target');
reset role;
select tests.login('b0000000-0000-4000-8000-000000000015');
select tests.throws($$select * from networking.sponsor_leads('e0000000-0000-4000-8000-000000000001')$$, 'NW003',
  '... and cannot read their own report any more');
rollback;

-- An invited (not joined) attendee in a sponsor group is not a sponsor yet.
begin;
update networking.attendees set status = 'invited' where id = 'c0000000-0000-4000-8000-000000000010';
select tests.login('b0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from networking.sponsor_lead_summary('e0000000-0000-4000-8000-000000000001')) = 1,
  'a sponsor who is not joined is not listed');
rollback;
