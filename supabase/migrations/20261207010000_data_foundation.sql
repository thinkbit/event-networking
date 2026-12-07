-- Data foundation: multi-tenant event networking (profiles, matchmaking, 1:1 meetings, chat, contacts).
--
-- Tenancy:
--   organizations own events. Org staff are rows in networking.org_roles (owner | admin | staff).
--   Attendees are external people: one networking.attendees row per (event, person), linked to the
--   auth user (user_id) when they join. Attendees are NOT org members.
--   networking.user_roles / is_admin() = PLATFORM admin (operators), read-only across orgs.
--
-- Isolation:
--   Every event-scoped table carries `event_id` and references other event-scoped rows with a
--   composite FK `(event_id, x_id) references t (event_id, id)`, so a row can never point at a row
--   of another event (and therefore never at another org). Events carry `org_id`.
--
-- Conventions for later migrations:
--   * RLS on every table, explicit policies per command, written with the helper functions below
--   * SECURITY DEFINER functions pin `search_path = ''` and schema-qualify every name
--   * nothing is granted to anon (no public pages; add an RPC if one is ever needed)
--   * business errors raise SQLSTATE NW001..NW008 (see README "Error codes")
--
-- Error codes raised by RPCs and triggers:
--   NW001 slot taken           an attendee already has a meeting (or blocked availability) in that slot
--   NW002 no free location     every eligible location already holds a meeting in that slot
--   NW003 not allowed          caller is not the right person, group rule or block forbids it
--   NW004 invalid state        request is no longer pending / transition not allowed
--   NW005 not found            unknown join code, request, badge or window
--   NW006 event not open       event is draft or closed
--   NW007 invite required      event is invite-only and the caller's email is not on the list
--   NW008 invalid schedule     slot layout conflicts with slots that already have bookings

-- Exclusion constraints on (uuid, tstzrange) need btree_gist. Supabase installs extensions in
-- schema `extensions`; default operator classes are found regardless of schema.
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

-- =============================================================================================
-- Utility functions used in column defaults
-- =============================================================================================

-- 8-character join code from an unambiguous alphabet (no 0/O/1/I). Uses gen_random_uuid() bytes,
-- which come from a cryptographic RNG; 256 is a multiple of 32, so each character is uniform.
create or replace function networking.new_join_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := pg_catalog.uuid_send(pg_catalog.gen_random_uuid());
  v_code text := '';
  v_i integer;
begin
  -- bytes 0-5 and 10-11 of a v4 UUID are fully random (6 and 8 hold version/variant bits)
  foreach v_i in array array[0, 1, 2, 3, 4, 5, 10, 11] loop
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, v_i) % 32) + 1, 1);
  end loop;
  return v_code;
end;
$$;

-- 32 hex characters, used in attendee badge QR codes.
create or replace function networking.new_badge_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select replace(pg_catalog.gen_random_uuid()::text, '-', '');
$$;

-- =============================================================================================
-- Tables
-- =============================================================================================

-- organizations: tenants (event organizers).
create table networking.organizations (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  name text not null,
  created_at timestamptz not null default now(),
  constraint organizations_slug_key unique (slug),
  constraint organizations_slug_format check (
    slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 63
  ),
  constraint organizations_name_length check (char_length(btrim(name)) between 1 and 200)
);

comment on table networking.organizations is 'Tenant: an event organizer. Create with networking.create_organization().';

-- profiles: one per auth user (account level, not event level). Created by trigger on sign-up.
create table networking.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  email text,
  created_at timestamptz not null default now(),
  constraint profiles_display_name_length check (display_name is null or char_length(display_name) <= 200)
);

comment on table networking.profiles is
  'One row per auth user (id = auth.users.id). Account-level only; per-event profile data lives in attendees.';

-- org_roles: org staff.
create table networking.org_roles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references networking.organizations (id) on delete cascade,
  profile_id uuid not null references networking.profiles (id) on delete cascade,
  role text not null,
  created_at timestamptz not null default now(),
  constraint org_roles_role_check check (role in ('owner', 'admin', 'staff')),
  constraint org_roles_org_profile_key unique (org_id, profile_id)
);

create index org_roles_profile_id_idx on networking.org_roles (profile_id);

comment on table networking.org_roles is
  'Org staff. owner: everything incl. owner roles; admin: org settings, staff, create/delete events; staff: run events (attendees, tags, schedule, meetings).';

-- events
create table networking.events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references networking.organizations (id) on delete cascade,
  name text not null,
  slug text not null,
  starts_on date not null,
  ends_on date not null,
  time_zone text not null default 'Asia/Manila',
  venue text,
  description text,
  status text not null default 'draft',
  join_code text not null default networking.new_join_code(),
  join_mode text not null default 'invite',
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint events_org_id_id_key unique (org_id, id),
  constraint events_org_slug_key unique (org_id, slug),
  constraint events_join_code_key unique (join_code),
  constraint events_join_code_format check (join_code ~ '^[A-Z0-9]{6,12}$'),
  constraint events_slug_format check (
    slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 63
  ),
  constraint events_name_length check (char_length(btrim(name)) between 1 and 200),
  constraint events_dates_order check (ends_on >= starts_on),
  constraint events_status_check check (status in ('draft', 'open', 'closed')),
  constraint events_join_mode_check check (join_mode in ('invite', 'open')),
  constraint events_description_length check (description is null or char_length(description) <= 5000),
  constraint events_settings_object check (jsonb_typeof(settings) = 'object')
);

create index events_org_starts_idx on networking.events (org_id, starts_on desc);

comment on column networking.events.join_mode is
  'invite: join_event() only links attendees whose email is on the invite list. open: anyone with the join code may join.';
comment on column networking.events.settings is
  'Free-form per-event settings for later modules (e.g. match weights for NET-04, request limits for NET-06). Validate in app code.';

-- attendee_groups: e.g. buyer, seller, sponsor, speaker.
create table networking.attendee_groups (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint attendee_groups_event_id_id_key unique (event_id, id),
  constraint attendee_groups_name_length check (char_length(btrim(name)) between 1 and 100)
);

create unique index attendee_groups_event_name_key on networking.attendee_groups (event_id, lower(name));

-- group_rules: directional "from_group may request meetings with to_group".
-- An event with NO rules allows every pair. Once an event has at least one rule, only listed
-- pairs are allowed and attendees without a group cannot request or receive requests.
create table networking.group_rules (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  from_group_id uuid not null,
  to_group_id uuid not null,
  created_at timestamptz not null default now(),
  constraint group_rules_from_fk foreign key (event_id, from_group_id)
    references networking.attendee_groups (event_id, id) on delete cascade,
  constraint group_rules_to_fk foreign key (event_id, to_group_id)
    references networking.attendee_groups (event_id, id) on delete cascade,
  constraint group_rules_pair_key unique (event_id, from_group_id, to_group_id)
);

comment on table networking.group_rules is
  'Directional: from_group may request meetings with to_group. No rules in an event = every pair allowed.';

-- attendees: a person in one event. user_id is null until they join.
create table networking.attendees (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  user_id uuid references networking.profiles (id) on delete set null,
  email text not null,
  name text not null,
  company text,
  job_title text,
  bio text,
  photo_path text,
  links jsonb not null default '[]'::jsonb,
  group_id uuid,
  visibility text not null default 'everyone',
  status text not null default 'invited',
  badge_code text not null default networking.new_badge_code(),
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint attendees_event_id_id_key unique (event_id, id),
  constraint attendees_badge_code_key unique (badge_code),
  constraint attendees_group_fk foreign key (event_id, group_id)
    references networking.attendee_groups (event_id, id) on delete set null (group_id),
  constraint attendees_email_format check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  constraint attendees_name_length check (char_length(btrim(name)) between 1 and 200),
  constraint attendees_company_length check (company is null or char_length(company) <= 200),
  constraint attendees_job_title_length check (job_title is null or char_length(job_title) <= 200),
  constraint attendees_bio_length check (bio is null or char_length(bio) <= 1000),
  constraint attendees_links_array check (
    jsonb_typeof(links) = 'array' and jsonb_array_length(links) <= 10
  ),
  constraint attendees_visibility_check check (visibility in ('everyone', 'matches', 'hidden')),
  constraint attendees_status_check check (status in ('invited', 'joined', 'removed')),
  constraint attendees_joined_has_user check (status <> 'joined' or user_id is not null)
);

create unique index attendees_event_email_key on networking.attendees (event_id, lower(email));
create unique index attendees_event_user_key on networking.attendees (event_id, user_id)
  where user_id is not null;
create index attendees_user_id_idx on networking.attendees (user_id);
create index attendees_event_status_idx on networking.attendees (event_id, status);
create index attendees_event_group_idx on networking.attendees (event_id, group_id);

comment on column networking.attendees.links is 'Array of {"label": text, "url": text}, at most 10.';
comment on column networking.attendees.visibility is
  'everyone: all joined attendees of the event. matches: attendees who match (shared interest or offer/seek complement, allowed group pair) or share a request/meeting. hidden: only people who share a request/meeting. Organizers always see everyone. Blocks hide in both directions.';
comment on column networking.attendees.badge_code is
  'Secret in the attendee''s badge QR. Another attendee saves the contact with networking.save_contact_by_badge().';

-- tag_categories / tags: organizer-defined per event (e.g. Industry > Fintech).
create table networking.tag_categories (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint tag_categories_event_id_id_key unique (event_id, id),
  constraint tag_categories_name_length check (char_length(btrim(name)) between 1 and 100)
);

create unique index tag_categories_event_name_key on networking.tag_categories (event_id, lower(name));

create table networking.tags (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  category_id uuid not null,
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint tags_event_id_id_key unique (event_id, id),
  constraint tags_category_fk foreign key (event_id, category_id)
    references networking.tag_categories (event_id, id) on delete cascade,
  constraint tags_name_length check (char_length(btrim(name)) between 1 and 100)
);

create unique index tags_category_name_key on networking.tags (category_id, lower(name));
create index tags_event_idx on networking.tags (event_id, category_id, sort_order);

-- attendee_tags: interest (I care about it), offer (I can provide it), seek (I am looking for it).
create table networking.attendee_tags (
  event_id uuid not null references networking.events (id) on delete cascade,
  attendee_id uuid not null,
  tag_id uuid not null,
  kind text not null,
  created_at timestamptz not null default now(),
  primary key (attendee_id, tag_id, kind),
  constraint attendee_tags_attendee_fk foreign key (event_id, attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint attendee_tags_tag_fk foreign key (event_id, tag_id)
    references networking.tags (event_id, id) on delete cascade,
  constraint attendee_tags_kind_check check (kind in ('interest', 'offer', 'seek'))
);

create index attendee_tags_tag_idx on networking.attendee_tags (tag_id, kind);
create index attendee_tags_event_idx on networking.attendee_tags (event_id);

-- recommendation_actions: an attendee saved or skipped another attendee (NET-04).
create table networking.recommendation_actions (
  event_id uuid not null references networking.events (id) on delete cascade,
  attendee_id uuid not null,
  other_attendee_id uuid not null,
  action text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (attendee_id, other_attendee_id),
  constraint recommendation_actions_attendee_fk foreign key (event_id, attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint recommendation_actions_other_fk foreign key (event_id, other_attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint recommendation_actions_action_check check (action in ('saved', 'skipped')),
  constraint recommendation_actions_not_self check (attendee_id <> other_attendee_id)
);

-- meeting_windows: when meetings can happen on an event day. Slots are generated from these.
create table networking.meeting_windows (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  day date not null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  slot_minutes integer not null default 15,
  breaks jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint meeting_windows_event_id_id_key unique (event_id, id),
  constraint meeting_windows_order check (end_at > start_at),
  constraint meeting_windows_slot_minutes_range check (slot_minutes between 5 and 240),
  constraint meeting_windows_fits_one_slot check (end_at - start_at >= make_interval(mins => slot_minutes)),
  constraint meeting_windows_breaks_array check (jsonb_typeof(breaks) = 'array')
);

create index meeting_windows_event_day_idx on networking.meeting_windows (event_id, day, start_at);

comment on column networking.meeting_windows.day is 'Local day in the event time zone; must equal start_at''s local date (trigger).';
comment on column networking.meeting_windows.breaks is
  'Array of {"start_at": timestamptz, "end_at": timestamptz} inside the window. Slots never overlap a break (NET-05 extend).';

-- slots: generated from windows by networking.generate_slots(window_id). Mirror: src/lib/domain/slots.ts.
-- Slots of one event never overlap (exclusion constraint), so "same slot" == "same time".
create table networking.slots (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  window_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint slots_event_id_id_key unique (event_id, id),
  constraint slots_window_fk foreign key (event_id, window_id)
    references networking.meeting_windows (event_id, id) on delete cascade,
  constraint slots_order check (ends_at > starts_at),
  constraint slots_no_overlap exclude using gist (
    event_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  )
);

create index slots_event_starts_idx on networking.slots (event_id, starts_at);
create index slots_window_idx on networking.slots (window_id);

-- locations: tables or rooms. Capacity is one meeting per slot (unique index on meetings).
create table networking.locations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  name text not null,
  reserved_group_id uuid,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint locations_event_id_id_key unique (event_id, id),
  constraint locations_reserved_group_fk foreign key (event_id, reserved_group_id)
    references networking.attendee_groups (event_id, id) on delete set null (reserved_group_id),
  constraint locations_name_length check (char_length(btrim(name)) between 1 and 100)
);

create unique index locations_event_name_key on networking.locations (event_id, lower(name));

comment on column networking.locations.reserved_group_id is
  'If set, only meetings where at least one attendee is in this group get this location (e.g. sponsor booths).';

-- availability_blocks: slots an attendee cannot meet in.
create table networking.availability_blocks (
  event_id uuid not null references networking.events (id) on delete cascade,
  attendee_id uuid not null,
  slot_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (attendee_id, slot_id),
  constraint availability_blocks_attendee_fk foreign key (event_id, attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint availability_blocks_slot_fk foreign key (event_id, slot_id)
    references networking.slots (event_id, id) on delete cascade
);

create index availability_blocks_slot_idx on networking.availability_blocks (slot_id);

-- meeting_requests
create table networking.meeting_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  from_attendee_id uuid not null,
  to_attendee_id uuid not null,
  slot_id uuid not null,
  message text,
  status text not null default 'pending',
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  constraint meeting_requests_event_id_id_key unique (event_id, id),
  constraint meeting_requests_from_fk foreign key (event_id, from_attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint meeting_requests_to_fk foreign key (event_id, to_attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint meeting_requests_slot_fk foreign key (event_id, slot_id)
    references networking.slots (event_id, id),
  constraint meeting_requests_not_self check (from_attendee_id <> to_attendee_id),
  constraint meeting_requests_status_check check (
    status in ('pending', 'accepted', 'declined', 'cancelled', 'expired')
  ),
  constraint meeting_requests_message_length check (message is null or char_length(message) <= 500),
  constraint meeting_requests_responded_consistency check (
    (status = 'pending') = (responded_at is null)
  )
);

-- One pending request per pair and slot.
create unique index meeting_requests_pending_key on networking.meeting_requests
  (from_attendee_id, to_attendee_id, slot_id) where status = 'pending';
create index meeting_requests_to_idx on networking.meeting_requests (to_attendee_id, status);
create index meeting_requests_from_idx on networking.meeting_requests (from_attendee_id, status);
create index meeting_requests_event_idx on networking.meeting_requests (event_id, created_at desc);
create index meeting_requests_slot_idx on networking.meeting_requests (slot_id);

-- meetings: created by networking.accept_meeting_request() (or by organizers).
create table networking.meetings (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  request_id uuid,
  slot_id uuid not null,
  location_id uuid not null,
  attendee_a uuid not null,
  attendee_b uuid not null,
  status text not null default 'scheduled',
  created_by uuid references networking.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint meetings_event_id_id_key unique (event_id, id),
  constraint meetings_request_key unique (request_id),
  constraint meetings_request_fk foreign key (event_id, request_id)
    references networking.meeting_requests (event_id, id) on delete set null (request_id),
  constraint meetings_slot_fk foreign key (event_id, slot_id)
    references networking.slots (event_id, id),
  constraint meetings_location_fk foreign key (event_id, location_id)
    references networking.locations (event_id, id),
  constraint meetings_attendee_a_fk foreign key (event_id, attendee_a)
    references networking.attendees (event_id, id) on delete cascade,
  constraint meetings_attendee_b_fk foreign key (event_id, attendee_b)
    references networking.attendees (event_id, id) on delete cascade,
  constraint meetings_not_self check (attendee_a <> attendee_b),
  constraint meetings_status_check check (status in ('scheduled', 'cancelled', 'held', 'no_show'))
);

-- DOUBLE-BOOKING GUARANTEE (location): one scheduled meeting per location per slot.
create unique index meetings_location_slot_key on networking.meetings (slot_id, location_id)
  where status = 'scheduled';
create index meetings_event_slot_idx on networking.meetings (event_id, slot_id);
create index meetings_attendee_a_idx on networking.meetings (attendee_a);
create index meetings_attendee_b_idx on networking.meetings (attendee_b);

comment on column networking.meetings.status is
  'scheduled -> cancelled | held | no_show. Only scheduled meetings occupy the slot and location.';

-- meeting_participants: one row per (meeting, attendee), maintained ONLY by trigger on meetings.
-- It exists so that "an attendee is in at most one scheduled meeting per slot" can be a plain
-- unique index (attendee_a/attendee_b are two columns, which a single index cannot cover).
create table networking.meeting_participants (
  event_id uuid not null references networking.events (id) on delete cascade,
  meeting_id uuid not null,
  attendee_id uuid not null,
  slot_id uuid not null,
  status text not null,
  primary key (meeting_id, attendee_id),
  constraint meeting_participants_meeting_fk foreign key (event_id, meeting_id)
    references networking.meetings (event_id, id) on delete cascade,
  constraint meeting_participants_attendee_fk foreign key (event_id, attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint meeting_participants_slot_fk foreign key (event_id, slot_id)
    references networking.slots (event_id, id),
  constraint meeting_participants_status_check check (status in ('scheduled', 'cancelled', 'held', 'no_show'))
);

-- DOUBLE-BOOKING GUARANTEE (attendee): one scheduled meeting per attendee per slot.
create unique index meeting_participants_attendee_slot_key on networking.meeting_participants (slot_id, attendee_id)
  where status = 'scheduled';
create index meeting_participants_attendee_idx on networking.meeting_participants (attendee_id, status);

comment on table networking.meeting_participants is
  'Derived from meetings by trigger (read-only for clients). Unique (slot_id, attendee_id) where scheduled prevents double-booking.';

-- messages: chat between two attendees who have an accepted (non-cancelled) meeting.
create table networking.messages (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  sender_attendee_id uuid not null,
  recipient_attendee_id uuid not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint messages_sender_fk foreign key (event_id, sender_attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint messages_recipient_fk foreign key (event_id, recipient_attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint messages_not_self check (sender_attendee_id <> recipient_attendee_id),
  constraint messages_body_length check (char_length(btrim(body)) between 1 and 2000)
);

create index messages_thread_idx on networking.messages (
  event_id,
  least(sender_attendee_id, recipient_attendee_id),
  greatest(sender_attendee_id, recipient_attendee_id),
  created_at
);
create index messages_unread_idx on networking.messages (recipient_attendee_id) where read_at is null;

-- contacts: an attendee's saved contacts. `note` is private to the owner.
create table networking.contacts (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  owner_attendee_id uuid not null,
  contact_attendee_id uuid not null,
  note text,
  source text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint contacts_owner_fk foreign key (event_id, owner_attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint contacts_contact_fk foreign key (event_id, contact_attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint contacts_pair_key unique (owner_attendee_id, contact_attendee_id),
  constraint contacts_not_self check (owner_attendee_id <> contact_attendee_id),
  constraint contacts_source_check check (source in ('qr', 'meeting')),
  constraint contacts_note_length check (note is null or char_length(note) <= 2000)
);

-- meeting_feedback: one per attendee per meeting (NET-07 extend).
create table networking.meeting_feedback (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  meeting_id uuid not null,
  attendee_id uuid not null,
  useful boolean,
  happened boolean,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint meeting_feedback_meeting_fk foreign key (event_id, meeting_id)
    references networking.meetings (event_id, id) on delete cascade,
  constraint meeting_feedback_attendee_fk foreign key (event_id, attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint meeting_feedback_one_per_attendee unique (meeting_id, attendee_id),
  constraint meeting_feedback_note_length check (note is null or char_length(note) <= 1000)
);

create index meeting_feedback_event_idx on networking.meeting_feedback (event_id);

-- attendee_blocks: blocker never sees blocked and vice versa; neither can request/message.
create table networking.attendee_blocks (
  event_id uuid not null references networking.events (id) on delete cascade,
  blocker_attendee_id uuid not null,
  blocked_attendee_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (blocker_attendee_id, blocked_attendee_id),
  constraint attendee_blocks_blocker_fk foreign key (event_id, blocker_attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint attendee_blocks_blocked_fk foreign key (event_id, blocked_attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint attendee_blocks_not_self check (blocker_attendee_id <> blocked_attendee_id)
);

create index attendee_blocks_blocked_idx on networking.attendee_blocks (blocked_attendee_id);

-- attendee_reports: reported profiles, reviewed by organizers (NET-02 extend).
create table networking.attendee_reports (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  reporter_attendee_id uuid not null,
  reported_attendee_id uuid not null,
  reason text not null,
  details text,
  status text not null default 'open',
  organizer_note text,
  reviewed_by uuid references networking.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint attendee_reports_reporter_fk foreign key (event_id, reporter_attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint attendee_reports_reported_fk foreign key (event_id, reported_attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint attendee_reports_not_self check (reporter_attendee_id <> reported_attendee_id),
  constraint attendee_reports_reason_check check (
    reason in ('spam', 'inappropriate', 'harassment', 'fake_profile', 'other')
  ),
  constraint attendee_reports_status_check check (status in ('open', 'dismissed', 'actioned')),
  constraint attendee_reports_details_length check (details is null or char_length(details) <= 2000),
  constraint attendee_reports_reviewed_consistency check (
    (status = 'open') = (reviewed_at is null)
  )
);

create index attendee_reports_event_status_idx on networking.attendee_reports (event_id, status, created_at desc);

-- outbox: every "email" goes here. NOTHING EVER SENDS REAL EMAIL.
create table networking.outbox (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references networking.organizations (id) on delete cascade,
  event_id uuid,
  to_email text not null,
  template text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued',
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  constraint outbox_event_fk foreign key (org_id, event_id)
    references networking.events (org_id, id) on delete cascade,
  constraint outbox_to_email_format check (to_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  constraint outbox_template_format check (template ~ '^[a-z0-9_.-]{1,64}$'),
  constraint outbox_payload_object check (jsonb_typeof(payload) = 'object'),
  constraint outbox_status_check check (status in ('queued', 'sent', 'failed')),
  constraint outbox_sent_has_time check (status <> 'sent' or sent_at is not null)
);

create index outbox_org_status_idx on networking.outbox (org_id, status, created_at desc);
create index outbox_event_idx on networking.outbox (event_id);

comment on table networking.outbox is 'Simulated email queue. Nothing sends real email.';

-- audit_log: append-only.
create table networking.audit_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references networking.organizations (id) on delete cascade,
  event_id uuid,
  actor_id uuid references networking.profiles (id) on delete set null,
  action text not null,
  target_table text,
  target_id uuid,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now(),
  constraint audit_log_event_fk foreign key (org_id, event_id)
    references networking.events (org_id, id) on delete cascade,
  constraint audit_log_action_format check (action ~ '^[a-z0-9_.:-]{1,64}$')
);

create index audit_log_org_created_idx on networking.audit_log (org_id, created_at desc);
create index audit_log_event_idx on networking.audit_log (event_id);

-- =============================================================================================
-- Helper functions (SECURITY DEFINER: they bypass RLS inside, so policies do not recurse).
-- Exposed helpers (granted to authenticated) only ever answer about the CALLER.
-- Internal helpers (_prefixed) take arbitrary attendees and are not granted to anyone.
-- =============================================================================================

create or replace function networking.has_org_role(org uuid, roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from networking.org_roles r
    where r.org_id = org
      and r.profile_id = (select auth.uid())
      and r.role = any (roles)
  );
$$;

comment on function networking.has_org_role(uuid, text[]) is
  'True when the caller holds one of `roles` (owner|admin|staff) in `org`.';

create or replace function networking.is_org_member(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select networking.has_org_role(org, array['owner', 'admin', 'staff']);
$$;

comment on function networking.is_org_member(uuid) is
  'True when the caller is staff of `org` (any org role). Attendees are NOT org members.';

create or replace function networking.can_manage_event(event uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from networking.events e
    join networking.org_roles r on r.org_id = e.org_id
    where e.id = event
      and r.profile_id = (select auth.uid())
      and r.role in ('owner', 'admin', 'staff')
  );
$$;

comment on function networking.can_manage_event(uuid) is
  'True when the caller is owner/admin/staff of the event''s organization.';

create or replace function networking.my_attendee_id(event uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.id
  from networking.attendees a
  where a.event_id = event
    and a.user_id = (select auth.uid())
    and a.status = 'joined';
$$;

comment on function networking.my_attendee_id(uuid) is
  'The caller''s JOINED attendee row in `event`, or null (invited/removed rows do not count).';

create or replace function networking.is_event_attendee(event uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select networking.my_attendee_id(event) is not null;
$$;

comment on function networking.is_event_attendee(uuid) is 'True when the caller has joined `event`.';

create or replace function networking.is_my_attendee(attendee uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from networking.attendees a
    where a.id = attendee
      and a.user_id = (select auth.uid())
      and a.status = 'joined'
  );
$$;

comment on function networking.is_my_attendee(uuid) is
  'True when attendee row `attendee` is the caller''s own joined row. Use for "own rows" policies.';

-- Internal: group rule check. No rules in the event => allowed.
create or replace function networking._group_pair_allowed(event uuid, from_group uuid, to_group uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    not exists (select 1 from networking.group_rules g where g.event_id = event)
    or exists (
      select 1
      from networking.group_rules g
      where g.event_id = event
        and g.from_group_id = from_group
        and g.to_group_id = to_group
    );
$$;

-- Internal: a block exists in either direction.
create or replace function networking._is_blocked_between(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from networking.attendee_blocks bl
    where (bl.blocker_attendee_id = a and bl.blocked_attendee_id = b)
       or (bl.blocker_attendee_id = b and bl.blocked_attendee_id = a)
  );
$$;

-- Internal: a and b share any meeting request or meeting (any status).
create or replace function networking._have_meeting_link(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (
      select 1
      from networking.meeting_requests r
      where (r.from_attendee_id = a and r.to_attendee_id = b)
         or (r.from_attendee_id = b and r.to_attendee_id = a)
    )
    or exists (
      select 1
      from networking.meetings m
      where (m.attendee_a = a and m.attendee_b = b)
         or (m.attendee_a = b and m.attendee_b = a)
    );
$$;

-- Internal: DB version of "matchScore(a, b) > 0" (src/lib/domain/matching.ts):
-- group pair allowed in either direction AND (shared interest OR offer meets seek either way).
create or replace function networking._is_match(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from networking.attendees x
    join networking.attendees y on y.event_id = x.event_id
    where x.id = a
      and y.id = b
      and x.id <> y.id
      and (
        networking._group_pair_allowed(x.event_id, x.group_id, y.group_id)
        or networking._group_pair_allowed(x.event_id, y.group_id, x.group_id)
      )
      and exists (
        select 1
        from networking.attendee_tags tx
        join networking.attendee_tags ty on ty.tag_id = tx.tag_id
        where tx.attendee_id = x.id
          and ty.attendee_id = y.id
          and (
            (tx.kind = 'interest' and ty.kind = 'interest')
            or (tx.kind = 'offer' and ty.kind = 'seek')
            or (tx.kind = 'seek' and ty.kind = 'offer')
          )
      )
  );
$$;

-- Internal: may attendee `viewer` see attendee `target`? (organizers are handled by callers)
create or replace function networking._attendee_visible_to(viewer uuid, target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when viewer is null or target is null then false
    when viewer = target then true
    else exists (
      select 1
      from networking.attendees v
      join networking.attendees t on t.event_id = v.event_id
      where v.id = viewer
        and t.id = target
        and v.status = 'joined'
        and t.status = 'joined'
        and not networking._is_blocked_between(v.id, t.id)
        and (
          t.visibility = 'everyone'
          or (t.visibility = 'matches'
              and (networking._is_match(v.id, t.id) or networking._have_meeting_link(v.id, t.id)))
          or (t.visibility = 'hidden' and networking._have_meeting_link(v.id, t.id))
        )
    )
  end;
$$;

create or replace function networking.can_see_attendee(attendee uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from networking.attendees t
    where t.id = attendee
      and (
        networking.can_manage_event(t.event_id)
        or networking._attendee_visible_to(networking.my_attendee_id(t.event_id), t.id)
      )
  );
$$;

comment on function networking.can_see_attendee(uuid) is
  'True when the caller may see attendee `attendee`: organizers of the event; self; joined attendees of the same event per visibility (everyone | matches | hidden) unless a block exists either way.';

create or replace function networking.can_request_meeting(from_attendee uuid, to_attendee uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from networking.attendees f
    join networking.attendees t on t.event_id = f.event_id
    join networking.events e on e.id = f.event_id
    where f.id = from_attendee
      and t.id = to_attendee
      and f.id <> t.id
      -- only answer for the caller's own row (or organizers of the event)
      and (f.user_id = (select auth.uid()) or networking.can_manage_event(f.event_id))
      and e.status = 'open'
      and f.status = 'joined'
      and t.status = 'joined'
      and not networking._is_blocked_between(f.id, t.id)
      and networking._group_pair_allowed(f.event_id, f.group_id, t.group_id)
      and networking._attendee_visible_to(f.id, t.id)
  );
$$;

comment on function networking.can_request_meeting(uuid, uuid) is
  'True when `from_attendee` (the caller''s row) may request a meeting with `to_attendee`: event open, both joined, no block, group rule allows from->to, target visible to sender.';

create or replace function networking.has_accepted_meeting(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from networking.meetings m
    join networking.attendees me on me.id in (a, b)
    where ((m.attendee_a = a and m.attendee_b = b) or (m.attendee_a = b and m.attendee_b = a))
      and m.status <> 'cancelled'
      and me.user_id = (select auth.uid())
      and me.status = 'joined'
  );
$$;

comment on function networking.has_accepted_meeting(uuid, uuid) is
  'True when a and b (one of them the caller) have a meeting that is not cancelled.';

create or replace function networking.can_message(sender uuid, recipient uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select networking.has_accepted_meeting(sender, recipient)
    and not networking._is_blocked_between(sender, recipient);
$$;

comment on function networking.can_message(uuid, uuid) is
  'True when sender and recipient (one of them the caller) have a non-cancelled meeting and no block. Gates messages.';

-- =============================================================================================
-- Triggers
-- =============================================================================================

create or replace function networking.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Profiles for new auth users, plus a backfill for users who signed in before this migration.
create or replace function networking.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into networking.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger networking_on_auth_user_created
  after insert on auth.users
  for each row execute function networking.handle_new_auth_user();

insert into networking.profiles (id, email, display_name)
select u.id, u.email, coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name')
from auth.users u
on conflict (id) do nothing;

-- org_roles: an org must always keep at least one owner (except when the org itself is deleted).
create or replace function networking.org_roles_keep_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner' or new.org_id <> old.org_id)
     and exists (select 1 from networking.organizations o where o.id = old.org_id)
     and not exists (
       select 1 from networking.org_roles r
       where r.org_id = old.org_id and r.role = 'owner' and r.id <> old.id
     ) then
    raise exception 'an organization needs at least one owner' using errcode = '23514';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger org_roles_keep_owner
  before update or delete on networking.org_roles
  for each row execute function networking.org_roles_keep_owner();

-- events: valid IANA time zone, normalized join code, org_id immutable.
create or replace function networking.events_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.join_code := upper(btrim(new.join_code));
  new.updated_at := now();

  if tg_op = 'UPDATE' and new.org_id <> old.org_id then
    raise exception 'an event cannot move to another organization' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' or new.time_zone is distinct from old.time_zone then
    if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = new.time_zone) then
      raise exception 'unknown time zone: %', new.time_zone using errcode = '22023';
    end if;
  end if;

  return new;
end;
$$;

create trigger events_before_write
  before insert or update on networking.events
  for each row execute function networking.events_before_write();

-- attendees: normalize email; column guard for attendees editing their own row.
--   organizers (can_manage_event): any column except event_id
--   the attendee themself: name, company, job_title, bio, photo_path, links, visibility
-- Runs as the caller (not SECURITY DEFINER): SECURITY DEFINER functions and the service role,
-- whose current_user is not anon/authenticated, are not restricted.
create or replace function networking.attendees_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.email := lower(btrim(new.email));

  if tg_op = 'INSERT' then
    if new.status = 'joined' and new.joined_at is null then
      new.joined_at := now();
    end if;
    return new;
  end if;

  new.updated_at := now();

  if new.event_id <> old.event_id then
    raise exception 'an attendee cannot move to another event' using errcode = '42501';
  end if;

  if new.status = 'joined' and old.status <> 'joined' and new.joined_at is null then
    new.joined_at := now();
  end if;

  if current_user not in ('anon', 'authenticated') or networking.can_manage_event(old.event_id) then
    return new;
  end if;

  if (new.user_id, new.email, new.group_id, new.status, new.badge_code, new.joined_at, new.created_at)
     is distinct from
     (old.user_id, old.email, old.group_id, old.status, old.badge_code, old.joined_at, old.created_at) then
    raise exception 'only organizers can change these attendee fields' using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger attendees_before_write
  before insert or update on networking.attendees
  for each row execute function networking.attendees_before_write();

-- meeting_windows: day must match the event's local date and lie within the event dates;
-- breaks must be well-formed and inside the window.
create or replace function networking.meeting_windows_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event networking.events%rowtype;
  v_break jsonb;
begin
  select * into v_event from networking.events e where e.id = new.event_id;

  if (new.start_at at time zone v_event.time_zone)::date <> new.day then
    raise exception 'window start must be on day % in time zone %', new.day, v_event.time_zone
      using errcode = '23514';
  end if;

  if new.day < v_event.starts_on or new.day > v_event.ends_on then
    raise exception 'window day must be within the event dates' using errcode = '23514';
  end if;

  for v_break in select value from jsonb_array_elements(new.breaks) loop
    if jsonb_typeof(v_break) <> 'object'
       or v_break ->> 'start_at' is null
       or v_break ->> 'end_at' is null
       or (v_break ->> 'end_at')::timestamptz <= (v_break ->> 'start_at')::timestamptz
       or (v_break ->> 'start_at')::timestamptz < new.start_at
       or (v_break ->> 'end_at')::timestamptz > new.end_at then
      raise exception 'each break needs start_at < end_at inside the window' using errcode = '23514';
    end if;
  end loop;

  return new;
end;
$$;

create trigger meeting_windows_validate
  before insert or update on networking.meeting_windows
  for each row execute function networking.meeting_windows_validate();

-- meeting_requests: column/transition guard for API users.
--   recipient: pending -> declined          sender: pending -> cancelled
--   organizers: pending -> declined | cancelled | expired
--   pending -> accepted only through networking.accept_meeting_request() (creates the meeting)
create or replace function networking.meeting_requests_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.responded_at := case when new.status = 'pending' then null else now() end;
  end if;

  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if (new.id, new.event_id, new.from_attendee_id, new.to_attendee_id, new.slot_id, new.message, new.created_at)
     is distinct from
     (old.id, old.event_id, old.from_attendee_id, old.to_attendee_id, old.slot_id, old.message, old.created_at) then
    raise exception 'meeting requests cannot be edited; cancel and send a new one' using errcode = '42501';
  end if;

  if new.status is not distinct from old.status then
    return new;
  end if;

  if old.status <> 'pending' then
    raise exception 'request is no longer pending' using errcode = 'NW004';
  end if;

  if new.status = 'accepted' then
    raise exception 'use accept_meeting_request() to accept' using errcode = 'NW004';
  end if;

  if networking.can_manage_event(old.event_id) and new.status in ('declined', 'cancelled', 'expired') then
    return new;
  end if;

  if new.status = 'declined' and networking.is_my_attendee(old.to_attendee_id) then
    return new;
  end if;

  if new.status = 'cancelled' and networking.is_my_attendee(old.from_attendee_id) then
    return new;
  end if;

  raise exception 'not allowed to set this request to %', new.status using errcode = 'NW003';
end;
$$;

create trigger meeting_requests_guard
  before update on networking.meeting_requests
  for each row execute function networking.meeting_requests_guard();

-- meetings: attendees/event are immutable for everyone; participants may only cancel a scheduled
-- meeting; organizers may change status, slot and location.
create or replace function networking.meetings_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();

  if (new.event_id, new.attendee_a, new.attendee_b) is distinct from (old.event_id, old.attendee_a, old.attendee_b) then
    raise exception 'meeting attendees cannot change; cancel and book a new meeting' using errcode = '42501';
  end if;

  if current_user not in ('anon', 'authenticated') or networking.can_manage_event(old.event_id) then
    return new;
  end if;

  if (new.request_id, new.slot_id, new.location_id, new.created_by, new.created_at)
     is distinct from
     (old.request_id, old.slot_id, old.location_id, old.created_by, old.created_at) then
    raise exception 'only organizers can move a meeting' using errcode = '42501';
  end if;

  if new.status is distinct from old.status
     and not (old.status = 'scheduled' and new.status = 'cancelled') then
    raise exception 'attendees can only cancel a scheduled meeting' using errcode = 'NW004';
  end if;

  return new;
end;
$$;

create trigger meetings_guard
  before update on networking.meetings
  for each row execute function networking.meetings_guard();

-- meetings -> meeting_participants (keeps the per-attendee double-booking index in sync).
create or replace function networking.meetings_sync_participants()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into networking.meeting_participants (event_id, meeting_id, attendee_id, slot_id, status)
    values
      (new.event_id, new.id, new.attendee_a, new.slot_id, new.status),
      (new.event_id, new.id, new.attendee_b, new.slot_id, new.status);
  elsif (new.slot_id, new.status) is distinct from (old.slot_id, old.status) then
    update networking.meeting_participants p
    set slot_id = new.slot_id, status = new.status
    where p.meeting_id = new.id;
  end if;
  return null;
end;
$$;

create trigger meetings_sync_participants
  after insert or update on networking.meetings
  for each row execute function networking.meetings_sync_participants();

-- messages: only the recipient may update, and only read_at.
create or replace function networking.messages_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if (new.id, new.event_id, new.sender_attendee_id, new.recipient_attendee_id, new.body, new.created_at)
     is distinct from
     (old.id, old.event_id, old.sender_attendee_id, old.recipient_attendee_id, old.body, old.created_at) then
    raise exception 'messages cannot be edited' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger messages_guard
  before update on networking.messages
  for each row execute function networking.messages_guard();

-- contacts: only note is editable.
create or replace function networking.contacts_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if current_user in ('anon', 'authenticated')
     and (new.event_id, new.owner_attendee_id, new.contact_attendee_id, new.source, new.created_at)
         is distinct from
         (old.event_id, old.owner_attendee_id, old.contact_attendee_id, old.source, old.created_at) then
    raise exception 'only the note of a contact can change' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger contacts_guard
  before update on networking.contacts
  for each row execute function networking.contacts_guard();

-- attendee_reports: reviewer bookkeeping.
create or replace function networking.attendee_reports_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.event_id, new.reporter_attendee_id, new.reported_attendee_id, new.reason, new.details, new.created_at)
         is distinct from
         (old.event_id, old.reporter_attendee_id, old.reported_attendee_id, old.reason, old.details, old.created_at) then
    raise exception 'report contents cannot change' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if new.status = 'open' then
      new.reviewed_at := null;
      new.reviewed_by := null;
    else
      new.reviewed_at := now();
      new.reviewed_by := (select auth.uid());
    end if;
  end if;
  return new;
end;
$$;

create trigger attendee_reports_before_update
  before update on networking.attendee_reports
  for each row execute function networking.attendee_reports_before_update();

create trigger recommendation_actions_set_updated_at
  before update on networking.recommendation_actions
  for each row execute function networking.set_updated_at();

create trigger meeting_feedback_set_updated_at
  before update on networking.meeting_feedback
  for each row execute function networking.set_updated_at();

-- =============================================================================================
-- RPCs (call with supabase.rpc(...))
-- =============================================================================================

-- Self-serve org creation: creates the org and makes the caller its owner.
create or replace function networking.create_organization(org_slug text, org_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_org uuid;
begin
  if v_uid is null then
    raise exception 'sign in to create an organization' using errcode = 'NW003';
  end if;

  insert into networking.profiles (id, email)
  select u.id, u.email from auth.users u where u.id = v_uid
  on conflict (id) do nothing;

  insert into networking.organizations (slug, name)
  values (org_slug, org_name)
  returning id into v_org;

  insert into networking.org_roles (org_id, profile_id, role)
  values (v_org, v_uid, 'owner');

  return v_org;
end;
$$;

comment on function networking.create_organization(text, text) is 'Creates an organization owned by the caller. Returns its id.';

-- Join an event with its join code. Rule:
--   1. the event must be open (NW006); unknown code -> NW005
--   2. caller already linked -> returns that row (removed -> NW003)
--   3. an invited row with the caller's CONFIRMED email and no user -> linked and set to joined
--   4. otherwise, if join_mode = 'open' -> a new joined row is created from the caller's profile
--   5. otherwise -> NW007 (invite required)
create or replace function networking.join_event(code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_event networking.events%rowtype;
  v_email text;
  v_name text;
  v_attendee networking.attendees%rowtype;
begin
  if v_uid is null then
    raise exception 'sign in to join an event' using errcode = 'NW003';
  end if;

  select * into v_event from networking.events e where e.join_code = upper(btrim(coalesce(code, '')));
  if not found then
    raise exception 'unknown join code' using errcode = 'NW005';
  end if;
  if v_event.status <> 'open' then
    raise exception 'this event is not open for joining' using errcode = 'NW006';
  end if;

  select * into v_attendee
  from networking.attendees a
  where a.event_id = v_event.id and a.user_id = v_uid;
  if found then
    if v_attendee.status = 'removed' then
      raise exception 'you were removed from this event' using errcode = 'NW003';
    end if;
    if v_attendee.status = 'invited' then
      update networking.attendees a set status = 'joined' where a.id = v_attendee.id;
    end if;
    return v_attendee.id;
  end if;

  select lower(u.email), coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name')
  into v_email, v_name
  from auth.users u
  where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null then
    raise exception 'confirm your email before joining' using errcode = 'NW003';
  end if;

  insert into networking.profiles (id, email, display_name)
  values (v_uid, v_email, v_name)
  on conflict (id) do nothing;

  select * into v_attendee
  from networking.attendees a
  where a.event_id = v_event.id and lower(a.email) = v_email
  for update;
  if found then
    if v_attendee.user_id is not null or v_attendee.status = 'removed' then
      raise exception 'this invite cannot be used by your account' using errcode = 'NW003';
    end if;
    update networking.attendees a
    set user_id = v_uid, status = 'joined'
    where a.id = v_attendee.id;
    return v_attendee.id;
  end if;

  if v_event.join_mode <> 'open' then
    raise exception 'this event is invite-only' using errcode = 'NW007';
  end if;

  select coalesce(nullif(btrim(p.display_name), ''), split_part(v_email, '@', 1)) into v_name
  from networking.profiles p where p.id = v_uid;

  insert into networking.attendees (event_id, user_id, email, name, status)
  values (v_event.id, v_uid, v_email, v_name, 'joined')
  returning id into v_attendee.id;

  return v_attendee.id;
end;
$$;

comment on function networking.join_event(text) is
  'Links (or, for open events, creates) the caller''s attendee row for the event with this join code. Returns the attendee id. Errors: NW003, NW005, NW006, NW007.';

-- Generate slots for a window (organizers). Mirror of generateSlots() in src/lib/domain/slots.ts:
-- step slot_minutes from start_at; a slot that would overlap a break restarts at the break's end;
-- a trailing partial slot is dropped. Existing slots with bookings are kept; unbooked slots of the
-- window that no longer fit are deleted. Returns the number of slots in the window.
create or replace function networking.generate_slots(window_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window networking.meeting_windows%rowtype;
  v_len interval;
  v_cursor timestamptz;
  v_end timestamptz;
  v_break_end timestamptz;
  v_starts timestamptz[] := '{}';
  v_ends timestamptz[] := '{}';
  v_count integer;
begin
  select * into v_window from networking.meeting_windows w where w.id = window_id;
  if not found then
    raise exception 'meeting window not found' using errcode = 'NW005';
  end if;

  if (select auth.uid()) is not null and not networking.can_manage_event(v_window.event_id) then
    raise exception 'only organizers can generate slots' using errcode = 'NW003';
  end if;

  v_len := make_interval(mins => v_window.slot_minutes);

  v_cursor := v_window.start_at;
  while v_cursor + v_len <= v_window.end_at loop
    v_end := v_cursor + v_len;
    select max((b ->> 'end_at')::timestamptz) into v_break_end
    from jsonb_array_elements(v_window.breaks) b
    where (b ->> 'start_at')::timestamptz < v_end
      and (b ->> 'end_at')::timestamptz > v_cursor;
    if v_break_end is not null then
      v_cursor := v_break_end;
    else
      v_starts := v_starts || v_cursor;
      v_ends := v_ends || v_end;
      v_cursor := v_end;
    end if;
  end loop;

  delete from networking.slots s
  where s.window_id = v_window.id
    and not exists (
      select 1 from unnest(v_starts, v_ends) as n (starts_at, ends_at)
      where n.starts_at = s.starts_at and n.ends_at = s.ends_at
    )
    and not exists (select 1 from networking.meeting_requests r where r.slot_id = s.id)
    and not exists (select 1 from networking.meetings m where m.slot_id = s.id);

  begin
    insert into networking.slots (event_id, window_id, starts_at, ends_at)
    select v_window.event_id, v_window.id, n.starts_at, n.ends_at
    from unnest(v_starts, v_ends) as n (starts_at, ends_at)
    where not exists (
      select 1 from networking.slots s
      where s.event_id = v_window.event_id and s.starts_at = n.starts_at and s.ends_at = n.ends_at
    );
  exception when exclusion_violation then
    raise exception 'new slots overlap existing slots (booked slots are never removed)' using errcode = 'NW008';
  end;

  select count(*) into v_count from networking.slots s where s.window_id = v_window.id;
  return v_count;
end;
$$;

comment on function networking.generate_slots(uuid) is
  'Organizers: (re)generate the slots of a meeting window. Keeps slots that have requests/meetings. Errors: NW003, NW005, NW008.';

-- Accept a meeting request (recipient only). Creates the meeting at a free location atomically.
--   NW005 request not found        NW003 caller is not the recipient / pair no longer allowed
--   NW004 request not pending      NW006 event not open
--   NW001 either attendee is busy (scheduled meeting or blocked availability) in the slot
--   NW002 no free (eligible) location in the slot
-- Concurrency: the request row is locked; candidate locations are locked with SKIP LOCKED and the
-- unique indexes are the final guarantee (a lost race on a location retries the next one).
create or replace function networking.accept_meeting_request(request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_req networking.meeting_requests%rowtype;
  v_from networking.attendees%rowtype;
  v_to networking.attendees%rowtype;
  v_event networking.events%rowtype;
  v_location uuid;
  v_meeting uuid;
  v_constraint text;
  v_attempt integer := 0;
begin
  select * into v_req from networking.meeting_requests r where r.id = request_id for update;
  if not found then
    raise exception 'meeting request not found' using errcode = 'NW005';
  end if;

  select * into v_to from networking.attendees a where a.id = v_req.to_attendee_id;
  if v_uid is null or v_to.user_id is distinct from v_uid or v_to.status <> 'joined' then
    raise exception 'only the recipient can accept this request' using errcode = 'NW003';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'request is no longer pending (%)', v_req.status using errcode = 'NW004';
  end if;

  select * into v_event from networking.events e where e.id = v_req.event_id;
  if v_event.status <> 'open' then
    raise exception 'event is not open' using errcode = 'NW006';
  end if;

  select * into v_from from networking.attendees a where a.id = v_req.from_attendee_id;
  if v_from.status <> 'joined'
     or networking._is_blocked_between(v_from.id, v_to.id)
     or not networking._group_pair_allowed(v_event.id, v_from.group_id, v_to.group_id) then
    raise exception 'this meeting is not allowed' using errcode = 'NW003';
  end if;

  if exists (
       select 1 from networking.meeting_participants p
       where p.slot_id = v_req.slot_id and p.status = 'scheduled'
         and p.attendee_id in (v_from.id, v_to.id)
     )
     or exists (
       select 1 from networking.availability_blocks b
       where b.slot_id = v_req.slot_id and b.attendee_id in (v_from.id, v_to.id)
     ) then
    raise exception 'one of you is already busy in this slot' using errcode = 'NW001';
  end if;

  loop
    v_attempt := v_attempt + 1;

    -- Eligible: active, not reserved or reserved for one of the two groups, free in this slot.
    -- Reserved locations matching a group are preferred, then sort_order, then name.
    select l.id into v_location
    from networking.locations l
    where l.event_id = v_event.id
      and l.active
      and (l.reserved_group_id is null or l.reserved_group_id in (v_from.group_id, v_to.group_id))
      and not exists (
        select 1 from networking.meetings m
        where m.slot_id = v_req.slot_id and m.location_id = l.id and m.status = 'scheduled'
      )
    order by (l.reserved_group_id is null), l.sort_order, l.name, l.id
    limit 1
    for update of l skip locked;

    if v_location is null then
      raise exception 'no free location in this slot' using errcode = 'NW002';
    end if;

    begin
      insert into networking.meetings (event_id, request_id, slot_id, location_id, attendee_a, attendee_b, status, created_by)
      values (v_event.id, v_req.id, v_req.slot_id, v_location, v_from.id, v_to.id, 'scheduled', v_uid)
      returning id into v_meeting;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'meeting_participants_attendee_slot_key' then
        raise exception 'one of you is already busy in this slot' using errcode = 'NW001';
      elsif v_constraint = 'meetings_location_slot_key' and v_attempt < 5 then
        continue;
      elsif v_constraint = 'meetings_location_slot_key' then
        raise exception 'no free location in this slot' using errcode = 'NW002';
      end if;
      raise;
    end;
  end loop;

  update networking.meeting_requests r
  set status = 'accepted'
  where r.id = v_req.id;

  -- Other pending requests involving either attendee in this slot can no longer be accepted.
  update networking.meeting_requests r
  set status = 'expired'
  where r.slot_id = v_req.slot_id
    and r.status = 'pending'
    and r.id <> v_req.id
    and (r.from_attendee_id in (v_from.id, v_to.id) or r.to_attendee_id in (v_from.id, v_to.id));

  insert into networking.outbox (org_id, event_id, to_email, template, payload)
  values (
    v_event.org_id, v_event.id, v_from.email, 'meeting.accepted',
    jsonb_build_object('meeting_id', v_meeting, 'request_id', v_req.id, 'with_attendee_id', v_to.id)
  );

  insert into networking.audit_log (org_id, event_id, actor_id, action, target_table, target_id, after)
  values (
    v_event.org_id, v_event.id, v_uid, 'meeting.accepted', 'meetings', v_meeting,
    jsonb_build_object('request_id', v_req.id, 'slot_id', v_req.slot_id, 'location_id', v_location)
  );

  return v_meeting;
end;
$$;

comment on function networking.accept_meeting_request(uuid) is
  'Recipient accepts a pending request: creates a scheduled meeting at a free location. Returns the meeting id. Errors: NW001 slot taken, NW002 no free location, NW003 not allowed, NW004 not pending, NW005 not found, NW006 event not open.';

-- Slots in which an attendee is busy (scheduled meeting or blocked availability), without saying why.
-- For the "pick a free slot" step of a meeting request. Only for attendees the caller can see.
create or replace function networking.attendee_busy_slots(attendee uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.slot_id
  from networking.meeting_participants p
  where p.attendee_id = attendee
    and p.status = 'scheduled'
    and networking.can_see_attendee(attendee)
  union
  select b.slot_id
  from networking.availability_blocks b
  where b.attendee_id = attendee
    and networking.can_see_attendee(attendee);
$$;

comment on function networking.attendee_busy_slots(uuid) is
  'Slot ids where `attendee` is busy (meeting or availability block). Empty unless the caller can see that attendee.';

-- Save a contact by scanning their badge QR (NET-07). Works for any joined attendee of the same
-- event (scanning in person overrides directory visibility), but never across a block.
create or replace function networking.save_contact_by_badge(code text, note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target networking.attendees%rowtype;
  v_me uuid;
  v_id uuid;
begin
  select * into v_target from networking.attendees a where a.badge_code = btrim(coalesce(code, ''));
  if not found or v_target.status <> 'joined' then
    raise exception 'unknown badge' using errcode = 'NW005';
  end if;

  v_me := networking.my_attendee_id(v_target.event_id);
  if v_me is null then
    raise exception 'unknown badge' using errcode = 'NW005';
  end if;
  if v_me = v_target.id or networking._is_blocked_between(v_me, v_target.id) then
    raise exception 'cannot save this contact' using errcode = 'NW003';
  end if;

  insert into networking.contacts (event_id, owner_attendee_id, contact_attendee_id, note, source)
  values (v_target.event_id, v_me, v_target.id, nullif(btrim(note), ''), 'qr')
  on conflict (owner_attendee_id, contact_attendee_id)
    do update set note = coalesce(excluded.note, networking.contacts.note)
  returning id into v_id;

  return v_id;
end;
$$;

comment on function networking.save_contact_by_badge(text, text) is
  'Caller saves the attendee whose badge_code was scanned as a contact (source qr). Returns the contact id. Errors: NW003, NW005.';

-- =============================================================================================
-- Directory view: the way attendees read OTHER attendees (safe columns only, no email/badge).
-- Deliberately NOT security_invoker: it runs as the view owner, and the WHERE clause applies
-- networking.can_see_attendee() for the calling user (auth.uid() is still the caller's).
-- =============================================================================================
create view networking.attendee_directory as
select
  a.id,
  a.event_id,
  a.name,
  a.company,
  a.job_title,
  a.bio,
  a.photo_path,
  a.links,
  a.group_id,
  a.joined_at
from networking.attendees a
where a.status = 'joined'
  and networking.can_see_attendee(a.id);

comment on view networking.attendee_directory is
  'Attendees the caller can see (visibility + blocks applied), without private columns. Use this for directory, recommendations, agendas and chat headers.';

-- =============================================================================================
-- Row level security
--   managers  = networking.can_manage_event(event_id)  (owner/admin/staff of the event''s org)
--   attendee  = networking.is_event_attendee(event_id) / networking.is_my_attendee(x_attendee_id)
--   platform  = networking.is_admin()                 (SELECT only, never writes)
-- Private attendee data (messages, contacts, saved/skipped, blocks they made) is NOT readable by
-- organizers or platform admins.
-- =============================================================================================

alter table networking.organizations enable row level security;
alter table networking.profiles enable row level security;
alter table networking.org_roles enable row level security;
alter table networking.events enable row level security;
alter table networking.attendee_groups enable row level security;
alter table networking.group_rules enable row level security;
alter table networking.attendees enable row level security;
alter table networking.tag_categories enable row level security;
alter table networking.tags enable row level security;
alter table networking.attendee_tags enable row level security;
alter table networking.recommendation_actions enable row level security;
alter table networking.meeting_windows enable row level security;
alter table networking.slots enable row level security;
alter table networking.locations enable row level security;
alter table networking.availability_blocks enable row level security;
alter table networking.meeting_requests enable row level security;
alter table networking.meetings enable row level security;
alter table networking.meeting_participants enable row level security;
alter table networking.messages enable row level security;
alter table networking.contacts enable row level security;
alter table networking.meeting_feedback enable row level security;
alter table networking.attendee_blocks enable row level security;
alter table networking.attendee_reports enable row level security;
alter table networking.outbox enable row level security;
alter table networking.audit_log enable row level security;

-- organizations ------------------------------------------------------------------------------
create policy "organizations_select_staff_attendee_or_platform"
  on networking.organizations for select
  to authenticated
  using (
    networking.is_org_member(id)
    or exists (
      select 1 from networking.events e
      where e.org_id = organizations.id and networking.is_event_attendee(e.id)
    )
    or (select networking.is_admin())
  );

-- No insert policy: organizations are created with networking.create_organization().

create policy "organizations_update_managers"
  on networking.organizations for update
  to authenticated
  using (networking.has_org_role(id, array['owner', 'admin']))
  with check (networking.has_org_role(id, array['owner', 'admin']));

create policy "organizations_delete_owner"
  on networking.organizations for delete
  to authenticated
  using (networking.has_org_role(id, array['owner']));

-- profiles -----------------------------------------------------------------------------------
create policy "profiles_select_own_colleagues_or_platform"
  on networking.profiles for select
  to authenticated
  using (
    id = (select auth.uid())
    or (select networking.is_admin())
    or exists (select 1 from networking.org_roles r where r.profile_id = profiles.id)
  );

create policy "profiles_insert_own"
  on networking.profiles for insert
  to authenticated
  with check (id = (select auth.uid()));

create policy "profiles_update_own"
  on networking.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- org_roles ----------------------------------------------------------------------------------
create policy "org_roles_select_staff_or_own"
  on networking.org_roles for select
  to authenticated
  using (
    profile_id = (select auth.uid())
    or networking.is_org_member(org_id)
    or (select networking.is_admin())
  );

-- owner/admin manage staff; only owners grant, change or remove the owner role.
create policy "org_roles_insert_managers"
  on networking.org_roles for insert
  to authenticated
  with check (
    networking.has_org_role(org_id, array['owner', 'admin'])
    and (role <> 'owner' or networking.has_org_role(org_id, array['owner']))
  );

create policy "org_roles_update_managers"
  on networking.org_roles for update
  to authenticated
  using (
    networking.has_org_role(org_id, array['owner', 'admin'])
    and (role <> 'owner' or networking.has_org_role(org_id, array['owner']))
  )
  with check (
    networking.has_org_role(org_id, array['owner', 'admin'])
    and (role <> 'owner' or networking.has_org_role(org_id, array['owner']))
  );

create policy "org_roles_delete_managers"
  on networking.org_roles for delete
  to authenticated
  using (
    networking.has_org_role(org_id, array['owner', 'admin'])
    and (role <> 'owner' or networking.has_org_role(org_id, array['owner']))
  );

-- events -------------------------------------------------------------------------------------
create policy "events_select_staff_attendee_or_platform"
  on networking.events for select
  to authenticated
  using (
    networking.can_manage_event(id)
    or networking.is_event_attendee(id)
    or (select networking.is_admin())
  );

create policy "events_insert_org_managers"
  on networking.events for insert
  to authenticated
  with check (networking.has_org_role(org_id, array['owner', 'admin']));

create policy "events_update_staff"
  on networking.events for update
  to authenticated
  using (networking.can_manage_event(id))
  with check (networking.is_org_member(org_id));

create policy "events_delete_org_managers"
  on networking.events for delete
  to authenticated
  using (networking.has_org_role(org_id, array['owner', 'admin']));

-- Event configuration readable by the event's attendees, managed by organizers:
-- attendee_groups, group_rules, tag_categories, tags, meeting_windows, slots, locations.
create policy "attendee_groups_select" on networking.attendee_groups for select to authenticated
  using (networking.can_manage_event(event_id) or networking.is_event_attendee(event_id) or (select networking.is_admin()));
create policy "attendee_groups_insert" on networking.attendee_groups for insert to authenticated
  with check (networking.can_manage_event(event_id));
create policy "attendee_groups_update" on networking.attendee_groups for update to authenticated
  using (networking.can_manage_event(event_id)) with check (networking.can_manage_event(event_id));
create policy "attendee_groups_delete" on networking.attendee_groups for delete to authenticated
  using (networking.can_manage_event(event_id));

create policy "group_rules_select" on networking.group_rules for select to authenticated
  using (networking.can_manage_event(event_id) or networking.is_event_attendee(event_id) or (select networking.is_admin()));
create policy "group_rules_insert" on networking.group_rules for insert to authenticated
  with check (networking.can_manage_event(event_id));
create policy "group_rules_update" on networking.group_rules for update to authenticated
  using (networking.can_manage_event(event_id)) with check (networking.can_manage_event(event_id));
create policy "group_rules_delete" on networking.group_rules for delete to authenticated
  using (networking.can_manage_event(event_id));

create policy "tag_categories_select" on networking.tag_categories for select to authenticated
  using (networking.can_manage_event(event_id) or networking.is_event_attendee(event_id) or (select networking.is_admin()));
create policy "tag_categories_insert" on networking.tag_categories for insert to authenticated
  with check (networking.can_manage_event(event_id));
create policy "tag_categories_update" on networking.tag_categories for update to authenticated
  using (networking.can_manage_event(event_id)) with check (networking.can_manage_event(event_id));
create policy "tag_categories_delete" on networking.tag_categories for delete to authenticated
  using (networking.can_manage_event(event_id));

create policy "tags_select" on networking.tags for select to authenticated
  using (networking.can_manage_event(event_id) or networking.is_event_attendee(event_id) or (select networking.is_admin()));
create policy "tags_insert" on networking.tags for insert to authenticated
  with check (networking.can_manage_event(event_id));
create policy "tags_update" on networking.tags for update to authenticated
  using (networking.can_manage_event(event_id)) with check (networking.can_manage_event(event_id));
create policy "tags_delete" on networking.tags for delete to authenticated
  using (networking.can_manage_event(event_id));

create policy "meeting_windows_select" on networking.meeting_windows for select to authenticated
  using (networking.can_manage_event(event_id) or networking.is_event_attendee(event_id) or (select networking.is_admin()));
create policy "meeting_windows_insert" on networking.meeting_windows for insert to authenticated
  with check (networking.can_manage_event(event_id));
create policy "meeting_windows_update" on networking.meeting_windows for update to authenticated
  using (networking.can_manage_event(event_id)) with check (networking.can_manage_event(event_id));
create policy "meeting_windows_delete" on networking.meeting_windows for delete to authenticated
  using (networking.can_manage_event(event_id));

create policy "slots_select" on networking.slots for select to authenticated
  using (networking.can_manage_event(event_id) or networking.is_event_attendee(event_id) or (select networking.is_admin()));
create policy "slots_insert" on networking.slots for insert to authenticated
  with check (networking.can_manage_event(event_id));
create policy "slots_update" on networking.slots for update to authenticated
  using (networking.can_manage_event(event_id)) with check (networking.can_manage_event(event_id));
create policy "slots_delete" on networking.slots for delete to authenticated
  using (networking.can_manage_event(event_id));

create policy "locations_select" on networking.locations for select to authenticated
  using (networking.can_manage_event(event_id) or networking.is_event_attendee(event_id) or (select networking.is_admin()));
create policy "locations_insert" on networking.locations for insert to authenticated
  with check (networking.can_manage_event(event_id));
create policy "locations_update" on networking.locations for update to authenticated
  using (networking.can_manage_event(event_id)) with check (networking.can_manage_event(event_id));
create policy "locations_delete" on networking.locations for delete to authenticated
  using (networking.can_manage_event(event_id));

-- attendees ----------------------------------------------------------------------------------
-- The table (with email and badge_code) is readable only by the attendee themself, organizers and
-- platform admins. Other attendees are read through networking.attendee_directory.
create policy "attendees_select_own_managers_or_platform"
  on networking.attendees for select
  to authenticated
  using (
    (user_id = (select auth.uid()) and status <> 'removed')
    or networking.can_manage_event(event_id)
    or (select networking.is_admin())
  );

create policy "attendees_insert_managers"
  on networking.attendees for insert
  to authenticated
  with check (networking.can_manage_event(event_id));

-- Column limits for self-edits are enforced by trigger attendees_before_write.
create policy "attendees_update_own_or_managers"
  on networking.attendees for update
  to authenticated
  using ((user_id = (select auth.uid()) and status = 'joined') or networking.can_manage_event(event_id))
  with check ((user_id = (select auth.uid()) and status = 'joined') or networking.can_manage_event(event_id));

create policy "attendees_delete_managers"
  on networking.attendees for delete
  to authenticated
  using (networking.can_manage_event(event_id));

-- attendee_tags ------------------------------------------------------------------------------
create policy "attendee_tags_select_visible"
  on networking.attendee_tags for select
  to authenticated
  using (
    networking.is_my_attendee(attendee_id)
    or networking.can_see_attendee(attendee_id)
    or (select networking.is_admin())
  );

create policy "attendee_tags_insert_own_or_managers"
  on networking.attendee_tags for insert
  to authenticated
  with check (networking.is_my_attendee(attendee_id) or networking.can_manage_event(event_id));

create policy "attendee_tags_delete_own_or_managers"
  on networking.attendee_tags for delete
  to authenticated
  using (networking.is_my_attendee(attendee_id) or networking.can_manage_event(event_id));

-- recommendation_actions (private to the attendee) --------------------------------------------
create policy "recommendation_actions_select_own" on networking.recommendation_actions for select to authenticated
  using (networking.is_my_attendee(attendee_id));
create policy "recommendation_actions_insert_own" on networking.recommendation_actions for insert to authenticated
  with check (networking.is_my_attendee(attendee_id));
create policy "recommendation_actions_update_own" on networking.recommendation_actions for update to authenticated
  using (networking.is_my_attendee(attendee_id)) with check (networking.is_my_attendee(attendee_id));
create policy "recommendation_actions_delete_own" on networking.recommendation_actions for delete to authenticated
  using (networking.is_my_attendee(attendee_id));

-- availability_blocks ------------------------------------------------------------------------
-- Others learn only "busy" through networking.attendee_busy_slots().
create policy "availability_blocks_select_own_or_managers" on networking.availability_blocks for select to authenticated
  using (networking.is_my_attendee(attendee_id) or networking.can_manage_event(event_id) or (select networking.is_admin()));
create policy "availability_blocks_insert_own" on networking.availability_blocks for insert to authenticated
  with check (networking.is_my_attendee(attendee_id));
create policy "availability_blocks_delete_own" on networking.availability_blocks for delete to authenticated
  using (networking.is_my_attendee(attendee_id));

-- meeting_requests ---------------------------------------------------------------------------
create policy "meeting_requests_select_parties_or_managers"
  on networking.meeting_requests for select
  to authenticated
  using (
    networking.is_my_attendee(from_attendee_id)
    or networking.is_my_attendee(to_attendee_id)
    or networking.can_manage_event(event_id)
    or (select networking.is_admin())
  );

create policy "meeting_requests_insert_sender"
  on networking.meeting_requests for insert
  to authenticated
  with check (
    status = 'pending'
    and responded_at is null
    and networking.is_my_attendee(from_attendee_id)
    and networking.can_request_meeting(from_attendee_id, to_attendee_id)
  );

-- Allowed transitions are enforced by trigger meeting_requests_guard.
create policy "meeting_requests_update_parties_or_managers"
  on networking.meeting_requests for update
  to authenticated
  using (
    networking.is_my_attendee(from_attendee_id)
    or networking.is_my_attendee(to_attendee_id)
    or networking.can_manage_event(event_id)
  )
  with check (
    networking.is_my_attendee(from_attendee_id)
    or networking.is_my_attendee(to_attendee_id)
    or networking.can_manage_event(event_id)
  );

create policy "meeting_requests_delete_managers"
  on networking.meeting_requests for delete
  to authenticated
  using (networking.can_manage_event(event_id));

-- meetings -----------------------------------------------------------------------------------
create policy "meetings_select_participants_or_managers"
  on networking.meetings for select
  to authenticated
  using (
    networking.is_my_attendee(attendee_a)
    or networking.is_my_attendee(attendee_b)
    or networking.can_manage_event(event_id)
    or (select networking.is_admin())
  );

-- Attendees get meetings only through accept_meeting_request(); organizers may book directly (NET-06 extend).
create policy "meetings_insert_managers"
  on networking.meetings for insert
  to authenticated
  with check (networking.can_manage_event(event_id));

create policy "meetings_update_participants_or_managers"
  on networking.meetings for update
  to authenticated
  using (
    networking.is_my_attendee(attendee_a)
    or networking.is_my_attendee(attendee_b)
    or networking.can_manage_event(event_id)
  )
  with check (
    networking.is_my_attendee(attendee_a)
    or networking.is_my_attendee(attendee_b)
    or networking.can_manage_event(event_id)
  );

create policy "meetings_delete_managers"
  on networking.meetings for delete
  to authenticated
  using (networking.can_manage_event(event_id));

-- meeting_participants (read-only; written by trigger) ---------------------------------------
create policy "meeting_participants_select_own_or_managers"
  on networking.meeting_participants for select
  to authenticated
  using (
    networking.is_my_attendee(attendee_id)
    or networking.can_manage_event(event_id)
    or (select networking.is_admin())
  );

-- messages (private to the two attendees) ----------------------------------------------------
create policy "messages_select_parties"
  on networking.messages for select
  to authenticated
  using (networking.is_my_attendee(sender_attendee_id) or networking.is_my_attendee(recipient_attendee_id));

create policy "messages_insert_sender_with_meeting"
  on networking.messages for insert
  to authenticated
  with check (
    read_at is null
    and networking.is_my_attendee(sender_attendee_id)
    and networking.can_message(sender_attendee_id, recipient_attendee_id)
  );

-- Recipient marks as read (trigger messages_guard allows only read_at to change).
create policy "messages_update_recipient"
  on networking.messages for update
  to authenticated
  using (networking.is_my_attendee(recipient_attendee_id))
  with check (networking.is_my_attendee(recipient_attendee_id));

-- contacts (private to the owner) ------------------------------------------------------------
create policy "contacts_select_owner" on networking.contacts for select to authenticated
  using (networking.is_my_attendee(owner_attendee_id));

create policy "contacts_insert_owner" on networking.contacts for insert to authenticated
  with check (
    networking.is_my_attendee(owner_attendee_id)
    and (
      (source = 'meeting' and networking.has_accepted_meeting(owner_attendee_id, contact_attendee_id))
      or (source = 'qr' and networking.can_see_attendee(contact_attendee_id))
    )
  );

create policy "contacts_update_owner" on networking.contacts for update to authenticated
  using (networking.is_my_attendee(owner_attendee_id)) with check (networking.is_my_attendee(owner_attendee_id));

create policy "contacts_delete_owner" on networking.contacts for delete to authenticated
  using (networking.is_my_attendee(owner_attendee_id));

-- meeting_feedback ---------------------------------------------------------------------------
create policy "meeting_feedback_select_own_or_managers" on networking.meeting_feedback for select to authenticated
  using (networking.is_my_attendee(attendee_id) or networking.can_manage_event(event_id) or (select networking.is_admin()));

create policy "meeting_feedback_insert_participant" on networking.meeting_feedback for insert to authenticated
  with check (
    networking.is_my_attendee(attendee_id)
    and exists (
      select 1 from networking.meetings m
      where m.id = meeting_feedback.meeting_id
        and (m.attendee_a = meeting_feedback.attendee_id or m.attendee_b = meeting_feedback.attendee_id)
    )
  );

create policy "meeting_feedback_update_own" on networking.meeting_feedback for update to authenticated
  using (networking.is_my_attendee(attendee_id)) with check (networking.is_my_attendee(attendee_id));

-- attendee_blocks ----------------------------------------------------------------------------
-- The blocked person never learns about the block (no SELECT for them).
create policy "attendee_blocks_select_blocker_or_managers" on networking.attendee_blocks for select to authenticated
  using (networking.is_my_attendee(blocker_attendee_id) or networking.can_manage_event(event_id));
create policy "attendee_blocks_insert_blocker" on networking.attendee_blocks for insert to authenticated
  with check (networking.is_my_attendee(blocker_attendee_id));
create policy "attendee_blocks_delete_blocker" on networking.attendee_blocks for delete to authenticated
  using (networking.is_my_attendee(blocker_attendee_id));

-- attendee_reports ---------------------------------------------------------------------------
create policy "attendee_reports_select_reporter_or_managers" on networking.attendee_reports for select to authenticated
  using (
    networking.is_my_attendee(reporter_attendee_id)
    or networking.can_manage_event(event_id)
    or (select networking.is_admin())
  );

create policy "attendee_reports_insert_reporter" on networking.attendee_reports for insert to authenticated
  with check (
    networking.is_my_attendee(reporter_attendee_id)
    and status = 'open'
    and reviewed_by is null
    and reviewed_at is null
    and organizer_note is null
  );

create policy "attendee_reports_update_managers" on networking.attendee_reports for update to authenticated
  using (networking.can_manage_event(event_id)) with check (networking.can_manage_event(event_id));

create policy "attendee_reports_delete_managers" on networking.attendee_reports for delete to authenticated
  using (networking.can_manage_event(event_id));

-- outbox -------------------------------------------------------------------------------------
-- Attendee-triggered emails are written by SECURITY DEFINER functions (see accept_meeting_request).
create policy "outbox_select_managers" on networking.outbox for select to authenticated
  using (networking.has_org_role(org_id, array['owner', 'admin']) or (select networking.is_admin()));

create policy "outbox_insert_staff_queued" on networking.outbox for insert to authenticated
  with check (status = 'queued' and sent_at is null and networking.is_org_member(org_id));

create policy "outbox_update_managers" on networking.outbox for update to authenticated
  using (networking.has_org_role(org_id, array['owner', 'admin']))
  with check (networking.has_org_role(org_id, array['owner', 'admin']));

create policy "outbox_delete_managers" on networking.outbox for delete to authenticated
  using (networking.has_org_role(org_id, array['owner', 'admin']));

-- audit_log (append-only) --------------------------------------------------------------------
create policy "audit_log_select_managers" on networking.audit_log for select to authenticated
  using (networking.has_org_role(org_id, array['owner', 'admin']) or (select networking.is_admin()));

create policy "audit_log_insert_self" on networking.audit_log for insert to authenticated
  with check (actor_id = (select auth.uid()) and networking.is_org_member(org_id));

-- =============================================================================================
-- Grants (defense in depth on top of RLS)
-- =============================================================================================

-- anon: nothing. (Default privileges already exclude anon; this also covers tables created
-- before the defaults were set.)
revoke all on all tables in schema networking from anon;
revoke all on all sequences in schema networking from anon;

revoke all on networking.attendee_directory from anon, authenticated;
grant select on networking.attendee_directory to authenticated;

-- Function-written / append-only tables.
revoke insert, update, delete, truncate on networking.meeting_participants from authenticated;
revoke update, delete, truncate on networking.audit_log from authenticated;
revoke delete on networking.messages from authenticated;
revoke truncate on all tables in schema networking from authenticated;

-- Functions: nothing for PUBLIC/anon; helpers and RPCs for signed-in users only.
revoke all on all functions in schema networking from public, anon;

grant execute on function networking.is_admin() to authenticated, service_role;
grant execute on function networking.has_org_role(uuid, text[]) to authenticated, service_role;
grant execute on function networking.is_org_member(uuid) to authenticated, service_role;
grant execute on function networking.can_manage_event(uuid) to authenticated, service_role;
grant execute on function networking.my_attendee_id(uuid) to authenticated, service_role;
grant execute on function networking.is_event_attendee(uuid) to authenticated, service_role;
grant execute on function networking.is_my_attendee(uuid) to authenticated, service_role;
grant execute on function networking.can_see_attendee(uuid) to authenticated, service_role;
grant execute on function networking.can_request_meeting(uuid, uuid) to authenticated, service_role;
grant execute on function networking.has_accepted_meeting(uuid, uuid) to authenticated, service_role;
grant execute on function networking.can_message(uuid, uuid) to authenticated, service_role;

grant execute on function networking.create_organization(text, text) to authenticated, service_role;
grant execute on function networking.join_event(text) to authenticated, service_role;
grant execute on function networking.generate_slots(uuid) to authenticated, service_role;
grant execute on function networking.accept_meeting_request(uuid) to authenticated, service_role;
grant execute on function networking.attendee_busy_slots(uuid) to authenticated, service_role;
grant execute on function networking.save_contact_by_badge(text, text) to authenticated, service_role;

-- Column defaults call these while inserting as the caller.
grant execute on function networking.new_join_code() to authenticated, service_role;
grant execute on function networking.new_badge_code() to authenticated, service_role;

-- Internal helpers and trigger functions: never called directly by clients.
revoke all on function networking._group_pair_allowed(uuid, uuid, uuid) from authenticated;
revoke all on function networking._have_meeting_link(uuid, uuid) from authenticated;
revoke all on function networking._is_match(uuid, uuid) from authenticated;
revoke all on function networking._attendee_visible_to(uuid, uuid) from authenticated;
revoke all on function networking._is_blocked_between(uuid, uuid) from authenticated;
revoke all on function networking.set_updated_at() from authenticated;
revoke all on function networking.handle_new_auth_user() from authenticated;
revoke all on function networking.org_roles_keep_owner() from authenticated;
revoke all on function networking.events_before_write() from authenticated;
revoke all on function networking.attendees_before_write() from authenticated;
revoke all on function networking.meeting_windows_validate() from authenticated;
revoke all on function networking.meeting_requests_guard() from authenticated;
revoke all on function networking.meetings_guard() from authenticated;
revoke all on function networking.meetings_sync_participants() from authenticated;
revoke all on function networking.messages_guard() from authenticated;
revoke all on function networking.contacts_guard() from authenticated;
revoke all on function networking.attendee_reports_before_update() from authenticated;
