-- Seed data for local development (`npx supabase db reset` runs this after the migrations).
--
-- FAKE DATA ONLY (RA 10173): every name is a placeholder ("Sample Attendee 01", ...), every email
-- is @example.com / @example.ph. Never add real people here. Never run this against production.
--
-- Fixed ids (handy in tests and the SQL editor):
--   orgs        a0000000-0000-4000-8000-00000000000{1,2}       (1 = Sample Events PH, 2 = Other Sample Org)
--   users       b0000000-0000-4000-8000-0000000000{01..04}     organizers / platform admin
--               b0000000-0000-4000-8000-0000000000{11..22}     attendee accounts 01..12
--   events      e0000000-0000-4000-8000-00000000000{1,2}       (1 = open expo, org 1; 2 = draft summit, org 2)
--   attendees   c0000000-0000-4000-8000-0000000000{01..12}     Sample Attendee 01..12 (event 1)
--   groups      f0000000-0000-4000-8000-00000000000{1..4}      buyer, seller, sponsor, speaker (event 1)
--
-- Event 1 (open, join code EXPO2026, invite-only):
--   attendees 01-10 joined, 11-12 invited (their accounts exist but have not joined yet)
--   attendee 08 visibility = matches, attendee 09 = hidden, attendee 06 blocked attendee 05
--   group rules: buyer<->seller, buyer<->sponsor, buyer<->speaker, seller<->speaker
--                (not allowed: buyer->buyer, seller->seller, seller<->sponsor, sponsor->sponsor, ...)
--   slots: Dec 10 09:00-12:00 (15 min, break 10:30-10:45) and Dec 11 13:00-15:00 (20 min), Asia/Manila
--
-- The fake auth users cannot sign in (no password). To try the app, sign in with your own account and:
--   insert into networking.org_roles (org_id, profile_id, role)
--   select 'a0000000-0000-4000-8000-000000000001', id, 'owner' from auth.users where email = '<you>';
-- or invite yourself to event 1 and run `select networking.join_event('EXPO2026');` as yourself.

-- -------------------------------------------------------------------------------------------
-- Fake auth users (profiles are created by the networking_on_auth_user_created trigger)
-- -------------------------------------------------------------------------------------------
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
select
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, '',
  now(), '{"provider": "email", "providers": ["email"]}'::jsonb,
  jsonb_build_object('full_name', u.full_name), now(), now(), '', '', '', ''
from (values
  ('b0000000-0000-4000-8000-000000000001'::uuid, 'organizer01@example.com', 'Sample Organizer 01'),
  ('b0000000-0000-4000-8000-000000000002'::uuid, 'organizer02@example.com', 'Sample Organizer 02'),
  ('b0000000-0000-4000-8000-000000000003'::uuid, 'organizer03@example.com', 'Sample Organizer 03'),
  ('b0000000-0000-4000-8000-000000000004'::uuid, 'platform.admin@example.com', 'Sample Platform Admin'),
  ('b0000000-0000-4000-8000-000000000011'::uuid, 'attendee01@example.ph', 'Sample Attendee 01'),
  ('b0000000-0000-4000-8000-000000000012'::uuid, 'attendee02@example.ph', 'Sample Attendee 02'),
  ('b0000000-0000-4000-8000-000000000013'::uuid, 'attendee03@example.ph', 'Sample Attendee 03'),
  ('b0000000-0000-4000-8000-000000000014'::uuid, 'attendee04@example.ph', 'Sample Attendee 04'),
  ('b0000000-0000-4000-8000-000000000015'::uuid, 'attendee05@example.ph', 'Sample Attendee 05'),
  ('b0000000-0000-4000-8000-000000000016'::uuid, 'attendee06@example.ph', 'Sample Attendee 06'),
  ('b0000000-0000-4000-8000-000000000017'::uuid, 'attendee07@example.ph', 'Sample Attendee 07'),
  ('b0000000-0000-4000-8000-000000000018'::uuid, 'attendee08@example.ph', 'Sample Attendee 08'),
  ('b0000000-0000-4000-8000-000000000019'::uuid, 'attendee09@example.ph', 'Sample Attendee 09'),
  ('b0000000-0000-4000-8000-000000000020'::uuid, 'attendee10@example.ph', 'Sample Attendee 10'),
  ('b0000000-0000-4000-8000-000000000021'::uuid, 'attendee11@example.ph', 'Sample Attendee 11'),
  ('b0000000-0000-4000-8000-000000000022'::uuid, 'attendee12@example.ph', 'Sample Attendee 12')
) as u (id, email, full_name);

insert into networking.user_roles (user_id, role) values
  ('b0000000-0000-4000-8000-000000000004', 'admin');

-- -------------------------------------------------------------------------------------------
-- Organizations, staff, events
-- -------------------------------------------------------------------------------------------
insert into networking.organizations (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000001', 'sample-events-ph', 'Sample Events PH'),
  ('a0000000-0000-4000-8000-000000000002', 'other-sample-org', 'Other Sample Org');

insert into networking.org_roles (org_id, profile_id, role) values
  ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'owner'),
  ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', 'staff'),
  ('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000003', 'owner');

insert into networking.events
  (id, org_id, name, slug, starts_on, ends_on, time_zone, venue, description, status, join_code, join_mode) values
  ('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   'Sample Business Expo 2026', 'sample-business-expo-2026', '2026-12-10', '2026-12-11', 'Asia/Manila',
   'Sample Convention Center, Hall B',
   'A two-day sample expo where buyers, sellers and sponsors book 1:1 meetings.',
   'open', 'EXPO2026', 'invite'),
  ('e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002',
   'Sample Tech Summit 2027', 'sample-tech-summit-2027', '2027-03-04', '2027-03-05', 'Asia/Manila',
   'Sample Hotel Ballroom', 'Draft event of another organization (cross-org isolation demo).',
   'draft', 'SUMMIT27', 'open');

-- -------------------------------------------------------------------------------------------
-- Event 1: groups, rules, tags
-- -------------------------------------------------------------------------------------------
insert into networking.attendee_groups (id, event_id, name, sort_order) values
  ('f0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'Buyer', 1),
  ('f0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001', 'Seller', 2),
  ('f0000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000001', 'Sponsor', 3),
  ('f0000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000001', 'Speaker', 4),
  ('f0000000-0000-4000-8000-000000000021', 'e0000000-0000-4000-8000-000000000002', 'Delegate', 1);

insert into networking.group_rules (event_id, from_group_id, to_group_id)
select 'e0000000-0000-4000-8000-000000000001', ('f0000000-0000-4000-8000-00000000000' || r.f)::uuid,
       ('f0000000-0000-4000-8000-00000000000' || r.t)::uuid
from (values
  ('1', '2'), ('2', '1'),   -- buyer <-> seller
  ('1', '3'), ('3', '1'),   -- buyer <-> sponsor
  ('1', '4'), ('4', '1'),   -- buyer <-> speaker
  ('2', '4'), ('4', '2')    -- seller <-> speaker
) as r (f, t);

insert into networking.tag_categories (id, event_id, name, sort_order) values
  ('d0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'Industry', 1),
  ('d0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001', 'Topic', 2);

insert into networking.tags (id, event_id, category_id, name, sort_order) values
  ('d1000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Fintech', 1),
  ('d1000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Agritech', 2),
  ('d1000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'E-commerce', 3),
  ('d1000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Logistics', 4),
  ('d1000000-0000-4000-8000-000000000005', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Healthtech', 5),
  ('d1000000-0000-4000-8000-000000000011', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'AI', 1),
  ('d1000000-0000-4000-8000-000000000012', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'Cloud hosting', 2),
  ('d1000000-0000-4000-8000-000000000013', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'Payments', 3),
  ('d1000000-0000-4000-8000-000000000014', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'Cybersecurity', 4),
  ('d1000000-0000-4000-8000-000000000015', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'Data privacy', 5);

-- -------------------------------------------------------------------------------------------
-- Attendees (event 1: 01-10 joined, 11-12 invited; event 2: two invites)
-- -------------------------------------------------------------------------------------------
insert into networking.attendees
  (id, event_id, user_id, email, name, company, job_title, bio, links, group_id, visibility, status) values
  ('c0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000011',
   'attendee01@example.ph', 'Sample Attendee 01', 'Sample Retail Corp', 'Procurement Lead',
   'Looking for payment and logistics partners for our sample stores.',
   '[{"label": "Website", "url": "https://example.ph/sample-retail"}]',
   'f0000000-0000-4000-8000-000000000001', 'everyone', 'joined'),
  ('c0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000012',
   'attendee02@example.ph', 'Sample Attendee 02', 'Sample Payments Inc.', 'Sales Director',
   'We sell a sample payment gateway.', '[]',
   'f0000000-0000-4000-8000-000000000002', 'everyone', 'joined'),
  ('c0000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000013',
   'attendee03@example.ph', 'Sample Attendee 03', 'Sample Farms Coop', 'Operations Manager', null, '[]',
   'f0000000-0000-4000-8000-000000000001', 'everyone', 'joined'),
  ('c0000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000014',
   'attendee04@example.ph', 'Sample Attendee 04', 'Sample Logistics Co.', 'Business Development', null, '[]',
   'f0000000-0000-4000-8000-000000000002', 'everyone', 'joined'),
  ('c0000000-0000-4000-8000-000000000005', 'e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000015',
   'attendee05@example.ph', 'Sample Attendee 05', 'Sample Cloud Sponsor', 'Partner Manager', 'Main sample sponsor.', '[]',
   'f0000000-0000-4000-8000-000000000003', 'everyone', 'joined'),
  ('c0000000-0000-4000-8000-000000000006', 'e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000016',
   'attendee06@example.ph', 'Sample Attendee 06', 'Sample Clinic Group', 'IT Head', null, '[]',
   'f0000000-0000-4000-8000-000000000001', 'everyone', 'joined'),
  ('c0000000-0000-4000-8000-000000000007', 'e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000017',
   'attendee07@example.ph', 'Sample Attendee 07', 'Sample University', 'Professor', 'Speaks on sample AI topics.', '[]',
   'f0000000-0000-4000-8000-000000000004', 'everyone', 'joined'),
  ('c0000000-0000-4000-8000-000000000008', 'e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000018',
   'attendee08@example.ph', 'Sample Attendee 08', 'Sample Security Ltd.', 'Founder', null, '[]',
   'f0000000-0000-4000-8000-000000000002', 'matches', 'joined'),
  ('c0000000-0000-4000-8000-000000000009', 'e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000019',
   'attendee09@example.ph', 'Sample Attendee 09', 'Sample Holdings', 'Investor', null, '[]',
   'f0000000-0000-4000-8000-000000000001', 'hidden', 'joined'),
  ('c0000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000020',
   'attendee10@example.ph', 'Sample Attendee 10', 'Sample Telco Sponsor', 'Marketing Lead', null, '[]',
   'f0000000-0000-4000-8000-000000000003', 'everyone', 'joined'),
  ('c0000000-0000-4000-8000-000000000011', 'e0000000-0000-4000-8000-000000000001', null,
   'attendee11@example.ph', 'Sample Attendee 11', 'Sample Foods Inc.', 'Purchasing Officer', null, '[]',
   'f0000000-0000-4000-8000-000000000001', 'everyone', 'invited'),
  ('c0000000-0000-4000-8000-000000000012', 'e0000000-0000-4000-8000-000000000001', null,
   'attendee12@example.ph', 'Sample Attendee 12', 'Sample Software House', 'CTO', null, '[]',
   'f0000000-0000-4000-8000-000000000002', 'everyone', 'invited'),
  ('c0000000-0000-4000-8000-000000000021', 'e0000000-0000-4000-8000-000000000002', null,
   'delegate01@example.com', 'Sample Delegate 01', 'Sample Agency', 'Analyst', null, '[]',
   'f0000000-0000-4000-8000-000000000021', 'everyone', 'invited'),
  ('c0000000-0000-4000-8000-000000000022', 'e0000000-0000-4000-8000-000000000002', null,
   'delegate02@example.com', 'Sample Delegate 02', 'Sample Startup', 'Founder', null, '[]',
   'f0000000-0000-4000-8000-000000000021', 'everyone', 'invited');

-- Tags: (attendee no, tag id suffix, kind)
insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind)
select 'e0000000-0000-4000-8000-000000000001',
       ('c0000000-0000-4000-8000-0000000000' || t.a)::uuid,
       ('d1000000-0000-4000-8000-0000000000' || t.tag)::uuid,
       t.kind
from (values
  ('01', '03', 'interest'), ('01', '13', 'seek'), ('01', '04', 'seek'), ('01', '11', 'interest'),
  ('02', '01', 'interest'), ('02', '13', 'offer'), ('02', '03', 'interest'),
  ('03', '02', 'interest'), ('03', '04', 'seek'), ('03', '12', 'seek'),
  ('04', '04', 'offer'), ('04', '03', 'interest'),
  ('05', '12', 'offer'), ('05', '11', 'interest'),
  ('06', '05', 'interest'), ('06', '14', 'seek'), ('06', '15', 'seek'),
  ('07', '11', 'offer'), ('07', '11', 'interest'),
  ('08', '14', 'offer'), ('08', '15', 'offer'),
  ('09', '01', 'interest'), ('09', '13', 'interest'),
  ('10', '12', 'offer'), ('10', '03', 'interest')
) as t (a, tag, kind);

-- -------------------------------------------------------------------------------------------
-- Meeting windows, slots and locations (event 1)
-- -------------------------------------------------------------------------------------------
insert into networking.meeting_windows (id, event_id, day, start_at, end_at, slot_minutes, breaks) values
  ('90000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', '2026-12-10',
   '2026-12-10 09:00+08', '2026-12-10 12:00+08', 15,
   '[{"start_at": "2026-12-10T10:30:00+08:00", "end_at": "2026-12-10T10:45:00+08:00"}]'),
  ('90000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001', '2026-12-11',
   '2026-12-11 13:00+08', '2026-12-11 15:00+08', 20, '[]');

select networking.generate_slots('90000000-0000-4000-8000-000000000001');
select networking.generate_slots('90000000-0000-4000-8000-000000000002');

insert into networking.locations (id, event_id, name, reserved_group_id, sort_order) values
  ('91000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'Table 1', null, 1),
  ('91000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001', 'Table 2', null, 2),
  ('91000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000001', 'Table 3', null, 3),
  ('91000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000001', 'Table 4', null, 4),
  ('91000000-0000-4000-8000-000000000005', 'e0000000-0000-4000-8000-000000000001', 'Sponsor Booth A',
   'f0000000-0000-4000-8000-000000000003', 5);

-- Attendee 04 cannot meet at 09:00 on day 1.
insert into networking.availability_blocks (event_id, attendee_id, slot_id)
select 'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', s.id
from networking.slots s
where s.event_id = 'e0000000-0000-4000-8000-000000000001' and s.starts_at = '2026-12-10 09:00+08';

-- Attendee 06 blocked attendee 05.
insert into networking.attendee_blocks (event_id, blocker_attendee_id, blocked_attendee_id) values
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000005');

-- -------------------------------------------------------------------------------------------
-- Meeting requests and meetings
-- -------------------------------------------------------------------------------------------
insert into networking.meeting_requests (id, event_id, from_attendee_id, to_attendee_id, slot_id, message, status)
select r.id::uuid, 'e0000000-0000-4000-8000-000000000001',
       ('c0000000-0000-4000-8000-0000000000' || r.f)::uuid,
       ('c0000000-0000-4000-8000-0000000000' || r.t)::uuid,
       (select s.id from networking.slots s
        where s.event_id = 'e0000000-0000-4000-8000-000000000001' and s.starts_at = r.at::timestamptz),
       r.msg, 'pending'
from (values
  ('92000000-0000-4000-8000-000000000001', '01', '02', '2026-12-10 09:00+08', 'Hi! Interested in your payment gateway for our sample stores.'),
  ('92000000-0000-4000-8000-000000000002', '03', '04', '2026-12-10 09:15+08', 'Would love to talk logistics for farm produce.'),
  ('92000000-0000-4000-8000-000000000003', '05', '01', '2026-12-10 09:30+08', 'Sponsor intro: sample cloud credits for retailers.'),
  ('92000000-0000-4000-8000-000000000004', '02', '03', '2026-12-10 09:45+08', 'Quick chat about payments for cooperatives?'),
  ('92000000-0000-4000-8000-000000000005', '07', '08', '2026-12-10 10:00+08', 'Let us compare notes on AI security.')
) as r (id, f, t, at, msg);

-- Accept two requests through the real RPC (as the recipient), so meetings, locations, outbox and
-- audit rows are created exactly as in the app.
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000012', false);
select networking.accept_meeting_request('92000000-0000-4000-8000-000000000001');
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000011', false);
select networking.accept_meeting_request('92000000-0000-4000-8000-000000000003');
select set_config('request.jwt.claim.sub', '', false);

update networking.meeting_requests set status = 'declined'
where id = '92000000-0000-4000-8000-000000000004';

-- -------------------------------------------------------------------------------------------
-- Messages, contacts, saved/skipped, reports, outbox (event 1)
-- -------------------------------------------------------------------------------------------
insert into networking.messages (event_id, sender_attendee_id, recipient_attendee_id, body, read_at, created_at) values
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001',
   'Thanks for the request! See you at the table.', now() - interval '50 minutes', now() - interval '1 hour'),
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002',
   'Great. I will bring our sample volume numbers.', now() - interval '40 minutes', now() - interval '45 minutes'),
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001',
   'Perfect, I will prepare a sample pricing sheet.', null, now() - interval '10 minutes');

insert into networking.contacts (event_id, owner_attendee_id, contact_attendee_id, note, source) values
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002',
   'Follow up on sample pricing next week.', 'meeting');

-- Sponsor leads (NET-08-5): Sample Attendee 05 and 10 are in the Sponsor group and scanned badges.
-- Attendee 05 shares the note on 03 and keeps the one on 04 private; 10 scanned 06 without a note.
insert into networking.contacts (event_id, owner_attendee_id, contact_attendee_id, note, note_shared, source) values
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000003',
   'Interested in sample cloud credits; send the pricing sheet.', true, 'qr'),
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000004',
   'Private sample reminder: ask about their budget.', false, 'qr'),
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000006',
   null, false, 'qr');

insert into networking.recommendation_actions (event_id, attendee_id, other_attendee_id, action) values
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'saved'),
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000008', 'skipped');

insert into networking.attendee_reports (event_id, reporter_attendee_id, reported_attendee_id, reason, details) values
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000005',
   'spam', 'Sent the same sample sales pitch several times.');

insert into networking.outbox (org_id, event_id, to_email, template, payload)
select 'a0000000-0000-4000-8000-000000000001', a.event_id, a.email, 'attendee.invite',
       jsonb_build_object('attendee_id', a.id, 'join_code', 'EXPO2026')
from networking.attendees a
where a.event_id = 'e0000000-0000-4000-8000-000000000001' and a.status = 'invited';

-- -------------------------------------------------------------------------------------------
-- Meeting feedback (event 1): both attendees of the first accepted meeting rated it (NET-08 export demo)
-- -------------------------------------------------------------------------------------------
insert into networking.meeting_feedback (event_id, meeting_id, attendee_id, useful, happened, note)
select m.event_id, m.id, f.attendee_id, f.useful, f.happened, f.note
from networking.meetings m
join (values
  ('c0000000-0000-4000-8000-000000000001'::uuid, true, true, 'Useful intro to the sample payment gateway.'),
  ('c0000000-0000-4000-8000-000000000002'::uuid, true, true, null)
) as f (attendee_id, useful, happened, note) on true
where m.request_id = '92000000-0000-4000-8000-000000000001';
