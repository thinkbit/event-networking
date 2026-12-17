/**
 * Database types for the `networking` schema.
 *
 * Generated from the migrations in supabase/migrations/*.sql (applied to a local Postgres) and then
 * hand-tuned: text columns with a CHECK constraint are typed as string unions below; `supabase gen
 * types` would emit plain `string` for them. After every migration, update this file in the same PR.
 * If you regenerate with
 *
 *   npx supabase gen types typescript --project-id <project-ref> --schema networking > src/lib/supabase/types.ts
 *
 * re-add the union types at the top, the Functions docs and the helper types at the bottom.
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

/** networking.user_roles.role: PLATFORM role (operators). Missing row = "user". */
export type PlatformRole = "admin" | "user";
/** networking.org_roles.role: staff of an organization. */
export type OrgRole = "owner" | "admin" | "staff";
export type EventStatus = "draft" | "open" | "closed";
/** invite: only invited emails can join. open: anyone with the join code. */
export type JoinMode = "invite" | "open";
export type Visibility = "everyone" | "matches" | "hidden";
export type AttendeeStatus = "invited" | "joined" | "removed";
export type TagKind = "interest" | "offer" | "seek";
export type RecommendationAction = "saved" | "skipped";
export type MeetingRequestStatus = "pending" | "accepted" | "declined" | "cancelled" | "expired";
export type MeetingStatus = "scheduled" | "cancelled" | "held" | "no_show";
export type ContactSource = "qr" | "meeting";
/** How a sponsor met a lead: scanned their badge, a held meeting, or both (NET-08-5). */
export type LeadMetVia = "scanned" | "meeting" | "both";
export type ReportReason = "spam" | "inappropriate" | "harassment" | "fake_profile" | "other";
export type ReportStatus = "open" | "dismissed" | "actioned";
export type OutboxStatus = "queued" | "sent" | "failed";
/** NET-03-5: onboarding_questions.kind. */
export type OnboardingQuestionKind = "single" | "multiple";

/** attendees.links items. */
export type AttendeeLink = { label: string; url: string };
/** meeting_windows.breaks items (ISO timestamps with offset). */
export type WindowBreak = { start_at: string; end_at: string };

export type Database = {
  networking: {
    Tables: {
      attendee_blocks: {
        Row: {
          event_id: string;
          blocker_attendee_id: string;
          blocked_attendee_id: string;
          created_at: string;
        };
        Insert: {
          event_id: string;
          blocker_attendee_id: string;
          blocked_attendee_id: string;
          created_at?: string;
        };
        Update: {
          event_id?: string;
          blocker_attendee_id?: string;
          blocked_attendee_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attendee_blocks_blocked_fk";
            columns: ["event_id", "blocked_attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "attendee_blocks_blocker_fk";
            columns: ["event_id", "blocker_attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "attendee_blocks_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
        ];
      };
      attendee_groups: {
        Row: {
          id: string;
          event_id: string;
          name: string;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          name: string;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          event_id?: string;
          name?: string;
          sort_order?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attendee_groups_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
        ];
      };
      attendee_reports: {
        Row: {
          id: string;
          event_id: string;
          reporter_attendee_id: string;
          reported_attendee_id: string;
          reason: ReportReason;
          details: string | null;
          status: ReportStatus;
          organizer_note: string | null;
          reviewed_by: string | null;
          reviewed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          reporter_attendee_id: string;
          reported_attendee_id: string;
          reason: ReportReason;
          details?: string | null;
          status?: ReportStatus;
          organizer_note?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          event_id?: string;
          reporter_attendee_id?: string;
          reported_attendee_id?: string;
          reason?: ReportReason;
          details?: string | null;
          status?: ReportStatus;
          organizer_note?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attendee_reports_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "attendee_reports_reported_fk";
            columns: ["event_id", "reported_attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "attendee_reports_reporter_fk";
            columns: ["event_id", "reporter_attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "attendee_reports_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      attendee_tags: {
        Row: {
          event_id: string;
          attendee_id: string;
          tag_id: string;
          kind: TagKind;
          created_at: string;
        };
        Insert: {
          event_id: string;
          attendee_id: string;
          tag_id: string;
          kind: TagKind;
          created_at?: string;
        };
        Update: {
          event_id?: string;
          attendee_id?: string;
          tag_id?: string;
          kind?: TagKind;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attendee_tags_attendee_fk";
            columns: ["event_id", "attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "attendee_tags_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "attendee_tags_tag_fk";
            columns: ["event_id", "tag_id"];
            isOneToOne: false;
            referencedRelation: "tags";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      attendees: {
        Row: {
          id: string;
          event_id: string;
          user_id: string | null;
          email: string;
          name: string;
          company: string | null;
          job_title: string | null;
          bio: string | null;
          photo_path: string | null;
          links: Json;
          group_id: string | null;
          visibility: Visibility;
          status: AttendeeStatus;
          badge_code: string;
          joined_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          user_id?: string | null;
          email: string;
          name: string;
          company?: string | null;
          job_title?: string | null;
          bio?: string | null;
          photo_path?: string | null;
          links?: Json;
          group_id?: string | null;
          visibility?: Visibility;
          status?: AttendeeStatus;
          badge_code?: string;
          joined_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          event_id?: string;
          user_id?: string | null;
          email?: string;
          name?: string;
          company?: string | null;
          job_title?: string | null;
          bio?: string | null;
          photo_path?: string | null;
          links?: Json;
          group_id?: string | null;
          visibility?: Visibility;
          status?: AttendeeStatus;
          badge_code?: string;
          joined_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attendees_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "attendees_group_fk";
            columns: ["event_id", "group_id"];
            isOneToOne: false;
            referencedRelation: "attendee_groups";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "attendees_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_log: {
        Row: {
          id: string;
          org_id: string;
          event_id: string | null;
          actor_id: string | null;
          action: string;
          target_table: string | null;
          target_id: string | null;
          before: Json | null;
          after: Json | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          event_id?: string | null;
          actor_id?: string | null;
          action: string;
          target_table?: string | null;
          target_id?: string | null;
          before?: Json | null;
          after?: Json | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          org_id?: string;
          event_id?: string | null;
          actor_id?: string | null;
          action?: string;
          target_table?: string | null;
          target_id?: string | null;
          before?: Json | null;
          after?: Json | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "audit_log_event_fk";
            columns: ["org_id", "event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["org_id", "id"];
          },
          {
            foreignKeyName: "audit_log_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      availability_blocks: {
        Row: {
          event_id: string;
          attendee_id: string;
          slot_id: string;
          created_at: string;
        };
        Insert: {
          event_id: string;
          attendee_id: string;
          slot_id: string;
          created_at?: string;
        };
        Update: {
          event_id?: string;
          attendee_id?: string;
          slot_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "availability_blocks_attendee_fk";
            columns: ["event_id", "attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "availability_blocks_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "availability_blocks_slot_fk";
            columns: ["event_id", "slot_id"];
            isOneToOne: false;
            referencedRelation: "slots";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      contacts: {
        Row: {
          id: string;
          event_id: string;
          owner_attendee_id: string;
          contact_attendee_id: string;
          note: string | null;
          /** The owner chose to share the note in their sponsor lead report (NET-08-5). */
          note_shared: boolean;
          source: ContactSource;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          owner_attendee_id: string;
          contact_attendee_id: string;
          note?: string | null;
          note_shared?: boolean;
          source: ContactSource;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          event_id?: string;
          owner_attendee_id?: string;
          contact_attendee_id?: string;
          note?: string | null;
          note_shared?: boolean;
          source?: ContactSource;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "contacts_contact_fk";
            columns: ["event_id", "contact_attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "contacts_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "contacts_owner_fk";
            columns: ["event_id", "owner_attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      events: {
        Row: {
          id: string;
          org_id: string;
          name: string;
          slug: string;
          starts_on: string;
          ends_on: string;
          time_zone: string;
          venue: string | null;
          description: string | null;
          status: EventStatus;
          join_code: string;
          join_mode: JoinMode;
          settings: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          name: string;
          slug: string;
          starts_on: string;
          ends_on: string;
          time_zone?: string;
          venue?: string | null;
          description?: string | null;
          status?: EventStatus;
          join_code?: string;
          join_mode?: JoinMode;
          settings?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          org_id?: string;
          name?: string;
          slug?: string;
          starts_on?: string;
          ends_on?: string;
          time_zone?: string;
          venue?: string | null;
          description?: string | null;
          status?: EventStatus;
          join_code?: string;
          join_mode?: JoinMode;
          settings?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "events_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      group_rules: {
        Row: {
          id: string;
          event_id: string;
          from_group_id: string;
          to_group_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          from_group_id: string;
          to_group_id: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          event_id?: string;
          from_group_id?: string;
          to_group_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "group_rules_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_rules_from_fk";
            columns: ["event_id", "from_group_id"];
            isOneToOne: false;
            referencedRelation: "attendee_groups";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "group_rules_to_fk";
            columns: ["event_id", "to_group_id"];
            isOneToOne: false;
            referencedRelation: "attendee_groups";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      locations: {
        Row: {
          id: string;
          event_id: string;
          name: string;
          reserved_group_id: string | null;
          active: boolean;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          name: string;
          reserved_group_id?: string | null;
          active?: boolean;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          event_id?: string;
          name?: string;
          reserved_group_id?: string | null;
          active?: boolean;
          sort_order?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "locations_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "locations_reserved_group_fk";
            columns: ["event_id", "reserved_group_id"];
            isOneToOne: false;
            referencedRelation: "attendee_groups";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      meeting_feedback: {
        Row: {
          id: string;
          event_id: string;
          meeting_id: string;
          attendee_id: string;
          useful: boolean | null;
          happened: boolean | null;
          note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          meeting_id: string;
          attendee_id: string;
          useful?: boolean | null;
          happened?: boolean | null;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          event_id?: string;
          meeting_id?: string;
          attendee_id?: string;
          useful?: boolean | null;
          happened?: boolean | null;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "meeting_feedback_attendee_fk";
            columns: ["event_id", "attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "meeting_feedback_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meeting_feedback_meeting_fk";
            columns: ["event_id", "meeting_id"];
            isOneToOne: false;
            referencedRelation: "meetings";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      meeting_participants: {
        Row: {
          event_id: string;
          meeting_id: string;
          attendee_id: string;
          slot_id: string;
          status: MeetingStatus;
        };
        Insert: {
          event_id: string;
          meeting_id: string;
          attendee_id: string;
          slot_id: string;
          status: MeetingStatus;
        };
        Update: {
          event_id?: string;
          meeting_id?: string;
          attendee_id?: string;
          slot_id?: string;
          status?: MeetingStatus;
        };
        Relationships: [
          {
            foreignKeyName: "meeting_participants_attendee_fk";
            columns: ["event_id", "attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "meeting_participants_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meeting_participants_meeting_fk";
            columns: ["event_id", "meeting_id"];
            isOneToOne: false;
            referencedRelation: "meetings";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "meeting_participants_slot_fk";
            columns: ["event_id", "slot_id"];
            isOneToOne: false;
            referencedRelation: "slots";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      meeting_requests: {
        Row: {
          id: string;
          event_id: string;
          from_attendee_id: string;
          to_attendee_id: string;
          slot_id: string;
          message: string | null;
          status: MeetingRequestStatus;
          responded_at: string | null;
          created_at: string;
          /** Set when the request proposes a new time for that meeting (NET-06-2). Written only by propose_new_time(). */
          reschedules_meeting_id: string | null;
        };
        Insert: {
          id?: string;
          event_id: string;
          from_attendee_id: string;
          to_attendee_id: string;
          slot_id: string;
          message?: string | null;
          status?: MeetingRequestStatus;
          responded_at?: string | null;
          created_at?: string;
          reschedules_meeting_id?: string | null;
        };
        Update: {
          id?: string;
          event_id?: string;
          from_attendee_id?: string;
          to_attendee_id?: string;
          slot_id?: string;
          message?: string | null;
          status?: MeetingRequestStatus;
          responded_at?: string | null;
          created_at?: string;
          reschedules_meeting_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "meeting_requests_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meeting_requests_from_fk";
            columns: ["event_id", "from_attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "meeting_requests_slot_fk";
            columns: ["event_id", "slot_id"];
            isOneToOne: false;
            referencedRelation: "slots";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "meeting_requests_to_fk";
            columns: ["event_id", "to_attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      /** NET-06-5: per-attendee limits on meeting requests for one event (null or no row = no limit). Owners/admins write. */
      request_limits: {
        Row: {
          event_id: string;
          max_requests_per_day: number | null;
          max_pending_requests: number | null;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          event_id: string;
          max_requests_per_day?: number | null;
          max_pending_requests?: number | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          event_id?: string;
          max_requests_per_day?: number | null;
          max_pending_requests?: number | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "request_limits_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: true;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
        ];
      };
      /** NET-04-5: weight (0-5) of each match factor for one event. No row = defaults 2, 4, 1. Owners/admins write. */
      matchmaking_settings: {
        Row: {
          event_id: string;
          weight_shared_interest: number;
          weight_offer_meets_seek: number;
          weight_group_pair: number;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          event_id: string;
          weight_shared_interest?: number;
          weight_offer_meets_seek?: number;
          weight_group_pair?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          event_id?: string;
          weight_shared_interest?: number;
          weight_offer_meets_seek?: number;
          weight_group_pair?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "matchmaking_settings_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: true;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
        ];
      };
      /** NET-04-5: attendee_id is featured to everyone in to_group_id. Organizers read; owners/admins insert and delete. */
      matchmaking_pins: {
        Row: {
          id: string;
          event_id: string;
          attendee_id: string;
          to_group_id: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          attendee_id: string;
          to_group_id: string;
          created_by?: string | null;
          created_at?: string;
        };
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: "matchmaking_pins_attendee_fkey";
            columns: ["event_id", "attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "matchmaking_pins_group_fkey";
            columns: ["event_id", "to_group_id"];
            isOneToOne: false;
            referencedRelation: "attendee_groups";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      meeting_windows: {
        Row: {
          id: string;
          event_id: string;
          day: string;
          start_at: string;
          end_at: string;
          slot_minutes: number;
          breaks: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          day: string;
          start_at: string;
          end_at: string;
          slot_minutes?: number;
          breaks?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          event_id?: string;
          day?: string;
          start_at?: string;
          end_at?: string;
          slot_minutes?: number;
          breaks?: Json;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "meeting_windows_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
        ];
      };
      meetings: {
        Row: {
          id: string;
          event_id: string;
          request_id: string | null;
          slot_id: string;
          location_id: string;
          attendee_a: string;
          attendee_b: string;
          status: MeetingStatus;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          /** NET-06-5: an organizer booked it (organizer_book_meeting); request_id is null then. */
          booked_by_organizer: boolean;
        };
        Insert: {
          id?: string;
          event_id: string;
          request_id?: string | null;
          slot_id: string;
          location_id: string;
          attendee_a: string;
          attendee_b: string;
          status?: MeetingStatus;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          booked_by_organizer?: boolean;
        };
        Update: {
          id?: string;
          event_id?: string;
          request_id?: string | null;
          slot_id?: string;
          location_id?: string;
          attendee_a?: string;
          attendee_b?: string;
          status?: MeetingStatus;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          booked_by_organizer?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "meetings_attendee_a_fk";
            columns: ["event_id", "attendee_a"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "meetings_attendee_b_fk";
            columns: ["event_id", "attendee_b"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "meetings_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meetings_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meetings_location_fk";
            columns: ["event_id", "location_id"];
            isOneToOne: false;
            referencedRelation: "locations";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "meetings_request_fk";
            columns: ["event_id", "request_id"];
            isOneToOne: false;
            referencedRelation: "meeting_requests";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "meetings_slot_fk";
            columns: ["event_id", "slot_id"];
            isOneToOne: false;
            referencedRelation: "slots";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      messages: {
        Row: {
          id: string;
          event_id: string;
          sender_attendee_id: string;
          recipient_attendee_id: string;
          body: string;
          read_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          sender_attendee_id: string;
          recipient_attendee_id: string;
          body: string;
          read_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          event_id?: string;
          sender_attendee_id?: string;
          recipient_attendee_id?: string;
          body?: string;
          read_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "messages_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "messages_recipient_fk";
            columns: ["event_id", "recipient_attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "messages_sender_fk";
            columns: ["event_id", "sender_attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      org_roles: {
        Row: {
          id: string;
          org_id: string;
          profile_id: string;
          role: OrgRole;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          profile_id: string;
          role: OrgRole;
          created_at?: string;
        };
        Update: {
          id?: string;
          org_id?: string;
          profile_id?: string;
          role?: OrgRole;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "org_roles_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "org_roles_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      organizations: {
        Row: {
          id: string;
          slug: string;
          name: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          name: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          name?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      outbox: {
        Row: {
          id: string;
          org_id: string;
          event_id: string | null;
          to_email: string;
          template: string;
          payload: Json;
          status: OutboxStatus;
          sent_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          event_id?: string | null;
          to_email: string;
          template: string;
          payload?: Json;
          status?: OutboxStatus;
          sent_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          org_id?: string;
          event_id?: string | null;
          to_email?: string;
          template?: string;
          payload?: Json;
          status?: OutboxStatus;
          sent_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "outbox_event_fk";
            columns: ["org_id", "event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["org_id", "id"];
          },
          {
            foreignKeyName: "outbox_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          id: string;
          display_name: string | null;
          email: string | null;
          created_at: string;
        };
        Insert: {
          id: string;
          display_name?: string | null;
          email?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          display_name?: string | null;
          email?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      recommendation_actions: {
        Row: {
          event_id: string;
          attendee_id: string;
          other_attendee_id: string;
          action: RecommendationAction;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          event_id: string;
          attendee_id: string;
          other_attendee_id: string;
          action: RecommendationAction;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          event_id?: string;
          attendee_id?: string;
          other_attendee_id?: string;
          action?: RecommendationAction;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "recommendation_actions_attendee_fk";
            columns: ["event_id", "attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "recommendation_actions_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recommendation_actions_other_fk";
            columns: ["event_id", "other_attendee_id"];
            isOneToOne: false;
            referencedRelation: "attendees";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      slots: {
        Row: {
          id: string;
          event_id: string;
          window_id: string;
          starts_at: string;
          ends_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          window_id: string;
          starts_at: string;
          ends_at: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          event_id?: string;
          window_id?: string;
          starts_at?: string;
          ends_at?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "slots_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "slots_window_fk";
            columns: ["event_id", "window_id"];
            isOneToOne: false;
            referencedRelation: "meeting_windows";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      tag_categories: {
        Row: {
          id: string;
          event_id: string;
          name: string;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          name: string;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          event_id?: string;
          name?: string;
          sort_order?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tag_categories_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
        ];
      };
      tags: {
        Row: {
          id: string;
          event_id: string;
          category_id: string;
          name: string;
          sort_order: number;
          created_at: string;
          /** Archived tags stay on existing profiles but cannot be picked again (NW009). */
          archived_at: string | null;
        };
        Insert: {
          id?: string;
          event_id: string;
          category_id: string;
          name: string;
          sort_order?: number;
          created_at?: string;
          archived_at?: string | null;
        };
        Update: {
          id?: string;
          event_id?: string;
          category_id?: string;
          name?: string;
          sort_order?: number;
          created_at?: string;
          archived_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "tags_category_fk";
            columns: ["event_id", "category_id"];
            isOneToOne: false;
            referencedRelation: "tag_categories";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "tags_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
        ];
      };
      user_roles: {
        Row: {
          user_id: string;
          role: PlatformRole;
          created_at: string;
        };
        Insert: {
          user_id: string;
          role: PlatformRole;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          role?: PlatformRole;
          created_at?: string;
        };
        Relationships: [];
      };
      /** NET-07-3: wrong badge codes per user (rate limit). Written only by record_badge_failure(). */
      badge_failures: {
        Row: {
          id: number;
          user_id: string;
          created_at: string;
        };
        Insert: {
          id?: never;
          user_id: string;
          created_at?: string;
        };
        Update: {
          id?: never;
          user_id?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      /** NET-03-5: questions attendees answer after joining; each option maps to a tag (an interest). */
      onboarding_questions: {
        Row: {
          id: string;
          event_id: string;
          prompt: string;
          kind: OnboardingQuestionKind;
          required: boolean;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          prompt: string;
          kind?: OnboardingQuestionKind;
          required?: boolean;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          event_id?: string;
          prompt?: string;
          kind?: OnboardingQuestionKind;
          required?: boolean;
          sort_order?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "onboarding_questions_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
        ];
      };
      /** NET-03-5: answer options; choosing one gives the attendee `tag_id` as an interest. */
      onboarding_options: {
        Row: {
          id: string;
          event_id: string;
          question_id: string;
          tag_id: string;
          label: string;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          question_id: string;
          tag_id: string;
          label: string;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          event_id?: string;
          question_id?: string;
          tag_id?: string;
          label?: string;
          sort_order?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "onboarding_options_question_fk";
            columns: ["event_id", "question_id"];
            isOneToOne: false;
            referencedRelation: "onboarding_questions";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "onboarding_options_tag_fk";
            columns: ["event_id", "tag_id"];
            isOneToOne: false;
            referencedRelation: "tags";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      /** NET-03-5: the options an attendee chose. Written only by set_my_onboarding_answers(). */
      onboarding_answers: {
        Row: {
          event_id: string;
          attendee_id: string;
          question_id: string;
          option_id: string;
          created_at: string;
        };
        Insert: {
          event_id: string;
          attendee_id: string;
          question_id: string;
          option_id: string;
          created_at?: string;
        };
        Update: {
          event_id?: string;
          attendee_id?: string;
          question_id?: string;
          option_id?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      /** NET-03-5: the attendee saved their onboarding answers at least once. Written only by the RPC. */
      onboarding_submissions: {
        Row: {
          event_id: string;
          attendee_id: string;
          submitted_at: string;
        };
        Insert: {
          event_id: string;
          attendee_id: string;
          submitted_at?: string;
        };
        Update: {
          event_id?: string;
          attendee_id?: string;
          submitted_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      attendee_directory: {
        Row: {
          id: string;
          event_id: string;
          name: string;
          company: string | null;
          job_title: string | null;
          bio: string | null;
          photo_path: string | null;
          links: Json;
          group_id: string | null;
          joined_at: string | null;
        };
        Relationships: [];
      };
      /** Like attendee_directory, but only people the caller may find in the directory (no hidden ones, except for organizers and self). */
      directory_listing: {
        Row: {
          id: string;
          event_id: string;
          name: string;
          company: string | null;
          job_title: string | null;
          bio: string | null;
          photo_path: string | null;
          links: Json;
          group_id: string | null;
          joined_at: string | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      has_org_role: { Args: { org: string; roles: string[] }; Returns: boolean };
      is_org_member: { Args: { org: string }; Returns: boolean };
      can_manage_event: { Args: { event: string }; Returns: boolean };
      /** Bug #90: caller is owner/admin of the event's org (event setup: groups, group rules). Staff: false. */
      can_configure_event: { Args: { event: string }; Returns: boolean };
      /** The caller's joined attendee id in the event, or null. */
      my_attendee_id: { Args: { event: string }; Returns: string | null };
      is_event_attendee: { Args: { event: string }; Returns: boolean };
      is_my_attendee: { Args: { attendee: string }; Returns: boolean };
      can_see_attendee: { Args: { attendee: string }; Returns: boolean };
      /** May the caller find this attendee in the directory and search? Like can_see_attendee, but never a hidden attendee (except for organizers and self). */
      can_list_attendee: { Args: { attendee: string }; Returns: boolean };
      can_request_meeting: { Args: { from_attendee: string; to_attendee: string }; Returns: boolean };
      has_accepted_meeting: { Args: { a: string; b: string }; Returns: boolean };
      can_message: { Args: { sender: string; recipient: string }; Returns: boolean };
      new_join_code: { Args: Record<PropertyKey, never>; Returns: string };
      new_badge_code: { Args: Record<PropertyKey, never>; Returns: string };
      /** Creates an org owned by the caller. Returns the org id. */
      create_organization: { Args: { org_slug: string; org_name: string }; Returns: string };
      /** Returns the caller's attendee id. Errors NW003, NW005, NW006, NW007, NW012 (NET-01-3). */
      join_event: { Args: { code: string }; Returns: string };
      /**
       * NET-01-3. Signed-in users: records one failed join for the caller (the app calls it after a
       * failed join_event). join_event raises NW012 after 10 failures in 15 minutes. Error NW003.
       */
      record_join_failure: { Args: Record<PropertyKey, never>; Returns: undefined };
      /** Organizers. Returns the number of slots in the window. Errors NW003, NW005, NW008, 23514 (over 500 slots or 20 breaks, NET-05-3). */
      generate_slots: { Args: { window_id: string }; Returns: number };
      /**
       * NET-05. Organizers: create (p_window_id null) or update a meeting window from the local day
       * and "HH:mm" times in the event time zone, then regenerate its slots. Returns the window id.
       * Errors NW003, NW004 (window has bookings), NW005, NW008 (overlaps another window), 23514.
       */
      save_meeting_window: {
        Args: {
          p_event_id: string;
          p_window_id: string | null;
          p_day: string;
          p_start_time: string;
          p_end_time: string;
          p_slot_minutes: number;
          /**
           * NET-05-5: breaks inside the window as local times, e.g. [{ start: "10:30", end: "10:45" }]
           * (each inside the window, no overlaps, at most 20; null or omitted keeps the current breaks).
           */
          p_breaks?: { start: string; end: string }[] | null;
        };
        Returns: string;
      };
      /** Recipient only. Returns the meeting id. Errors NW001-NW006. */
      accept_meeting_request: { Args: { request_id: string }; Returns: string };
      /**
       * NET-06-5: an organizer books a scheduled meeting for two joined attendees in a slot (same double-booking and
       * location rules as accept_meeting_request; group rules do not apply, blocks do). Returns the meeting id.
       * Errors NW001 busy, NW002 no free table, NW003 not allowed, NW006 event not open.
       */
      organizer_book_meeting: { Args: { p_attendee_a: string; p_attendee_b: string; p_slot: string }; Returns: string };
      /**
       * Sends a meeting request as the caller (NET-06-1). Message max 300 characters (trimmed, blank = null).
       * Returns the request id. Errors NW003 (group rule, block, other event), NW005 (slot), NW006, NW016 (daily limit), NW017 (pending limit), 22023, 23505.
       */
      request_meeting: { Args: { p_to_attendee: string; p_slot: string; p_message?: string | null }; Returns: string };
      /** Recipient declines a pending request (NET-06-1). Errors NW003, NW004 (already answered), NW005. */
      decline_meeting_request: { Args: { p_request: string }; Returns: undefined };
      /** Either attendee cancels a scheduled meeting (NET-06-2). Errors NW003, NW004, NW005. */
      cancel_meeting: { Args: { p_meeting: string }; Returns: undefined };
      /**
       * Either attendee of a scheduled meeting asks the other for a new slot (NET-06-2): a pending request linked
       * to the meeting; accepting it moves the meeting. Returns the request id. Errors NW003-NW006, 22023, 23505.
       */
      propose_new_time: { Args: { p_meeting: string; p_slot: string; p_message?: string | null }; Returns: string };
      /** The sender withdraws a pending request (NET-06-2). Errors NW003, NW004, NW005. */
      cancel_meeting_request: { Args: { p_request: string }; Returns: undefined };
      /** Slot ids where the attendee is busy (meeting or blocked availability). */
      attendee_busy_slots: { Args: { attendee: string }; Returns: string[] };
      /** Saves the scanned attendee as a contact. Returns the contact id. Errors NW003, NW005, NW015 (NET-07-3). */
      save_contact_by_badge: { Args: { code: string; note?: string | null }; Returns: string };
      /**
       * Organizer dashboard (NET-08-1). Organizers of the event's org only (NW003 otherwise).
       * First row = all days (day is null), then one row per event day. See the migration header.
       */
      event_dashboard: {
        Args: { p_event: string };
        Returns: {
          day: string | null;
          attendees_joined: number;
          profiles_completed: number;
          requests_sent: number;
          requests_accepted: number;
          meetings_booked: number;
          meetings_held: number;
        }[];
      };
      /**
       * Organizer meetings table (NET-08-2): meetings of one event, filtered and paginated in the
       * database. total_count (on every row) = matching meetings. Any org role; NW003 otherwise.
       * Errors: NW003, 22023 (unknown status).
       */
      event_meetings: {
        Args: {
          p_event: string;
          p_day?: string | null;
          p_status?: string | null;
          p_location?: string | null;
          p_group?: string | null;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: {
          meeting_id: string;
          day: string;
          starts_at: string;
          ends_at: string;
          location_id: string;
          location_name: string;
          status: MeetingStatus;
          attendee_a_id: string;
          attendee_a_name: string;
          attendee_a_company: string | null;
          attendee_a_group: string | null;
          attendee_b_id: string;
          attendee_b_name: string;
          attendee_b_company: string | null;
          attendee_b_group: string | null;
          booked_at: string;
          total_count: number;
        }[];
      };
      /** Marks a meeting held or no_show (any org role) and logs it. Returns the status. Errors NW003, NW004, 22023. */
      mark_meeting_outcome: { Args: { p_meeting: string; p_status: string }; Returns: string };
      /** CSV rows, owner/admin only; writes an audit_log row export.attendees. Errors NW003. One page (p_limit clamped to 1-1000, default 1000; p_offset default 0); only the page at offset 0 writes the audit row. */
      export_attendees: {
        Args: { p_event: string; p_limit?: number; p_offset?: number };
        Returns: {
          name: string;
          email: string;
          company: string | null;
          job_title: string | null;
          group_name: string | null;
          status: string;
          visibility: string;
          joined_at: string | null;
          time_zone: string;
        }[];
      };
      /** CSV rows, owner/admin only; writes an audit_log row export.meetings. Errors NW003. One page (p_limit clamped to 1-1000, default 1000; p_offset default 0); only the page at offset 0 writes the audit row. */
      export_meetings: {
        Args: { p_event: string; p_limit?: number; p_offset?: number };
        Returns: {
          meeting_id: string;
          day: string;
          starts_at: string;
          ends_at: string;
          time_zone: string;
          location_name: string;
          status: string;
          source: string;
          attendee_a_name: string;
          attendee_a_email: string;
          attendee_a_company: string | null;
          attendee_a_group: string | null;
          attendee_b_name: string;
          attendee_b_email: string;
          attendee_b_company: string | null;
          attendee_b_group: string | null;
          booked_at: string;
        }[];
      };
      /** Every sponsor/exhibitor of the event with their lead counts. Any org role of the event's organization (NW003). */
      sponsor_lead_summary: {
        Args: { p_event: string };
        Returns: {
          sponsor_id: string;
          name: string;
          company: string | null;
          group_name: string;
          leads: number;
          scanned: number;
          met: number;
          shared_notes: number;
        }[];
      };
      /** One page of a sponsor's leads with the total. Caller: an org role of the event, or the sponsor (p_sponsor null = me). Others NW003; a non-sponsor target 22023. Notes only when shared; no email. */
      sponsor_leads: {
        Args: { p_event: string; p_sponsor?: string | null; p_limit?: number; p_offset?: number };
        Returns: {
          lead_id: string;
          name: string;
          job_title: string | null;
          company: string | null;
          met_via: LeadMetVia;
          shared_note: string | null;
          total: number;
        }[];
      };
      /** Lead CSV rows (no email): owner/admin of the organization, or the sponsor for their own leads; NW003 otherwise. One page (p_limit 1-1000); the page at offset 0 writes the audit row export.sponsor_leads. */
      export_sponsor_leads: {
        Args: { p_event: string; p_sponsor?: string | null; p_limit?: number; p_offset?: number };
        Returns: {
          name: string;
          job_title: string | null;
          company: string | null;
          met_via: LeadMetVia;
          shared_note: string | null;
        }[];
      };
      /** Feedback CSV rows, aggregates only (NET-07-5): per event day, meetings ended / held / no-show / not marked and the number of ratings. Never a rater, a note or the useful / not useful split. Owner/admin only; writes export.feedback. Errors NW003. One page (p_limit clamped to 1-1000, default 1000; p_offset default 0); only the page at offset 0 writes the audit row. */
      export_feedback: {
        Args: { p_event: string; p_limit?: number; p_offset?: number };
        Returns: {
          day: string;
          time_zone: string;
          meetings_ended: number;
          meetings_held: number;
          meetings_no_show: number;
          meetings_unmarked: number;
          ratings: number;
        }[];
      };
      /**
       * NET-03: replaces the caller's interests, offers and seeks in the event (kept tags stay, even
       * archived ones). Errors NW003, NW005, NW009 (archived), NW010 (over 10 per kind), NW011 (offer and seek).
       */
      /**
       * NET-03-2. True when `p_from` is the caller's own joined row, `p_to` is visible to them in the
       * same open event and the group rules do not allow from -> to. Used by the meeting_requests
       * insert trigger (direct inserts then fail with NW003).
       */
      group_rule_forbids_request: { Args: { p_from: string; p_to: string }; Returns: boolean };
      set_my_tags: {
        Args: { event: string; interest_ids: string[]; offer_ids: string[]; seek_ids: string[] };
        Returns: undefined;
      };
      /** NET-02-5: the caller's own Blocked list for an event (name, company, title only; empty for non-attendees). */
      my_blocked_attendees: {
        Args: { p_event: string };
        Returns: {
          attendee_id: string;
          name: string;
          company: string | null;
          job_title: string | null;
          blocked_at: string;
        }[];
      };
      /**
       * NET-02-5: organizers dismiss or action an open report; remove_attendee (only with 'actioned')
       * sets the reported attendee to removed. Errors NW003, NW005 (missing or not yours), NW013 (already
       * reviewed), 22023 (bad status, removal without actioned, note over 2000).
       */
      review_attendee_report: {
        Args: { p_report: string; p_status: string; p_note?: string | null; p_remove_attendee?: boolean };
        Returns: undefined;
      };
      /** Storage policy helpers of the profile-photos bucket (path <event_id>/<attendee_id>/<file>). */
      photo_path_event: { Args: { object_name: string }; Returns: string | null };
      photo_path_attendee: { Args: { object_name: string }; Returns: string | null };
      can_read_profile_photo: { Args: { object_name: string }; Returns: boolean };
      can_write_profile_photo: { Args: { object_name: string }; Returns: boolean };
      /** NET-01: owners/admins add an existing account as organizer (owner role: owners only). Returns the org_roles id. Errors NW003, NW005, 23505, 22023. */
      add_org_role: { Args: { org: string; member_email: string; member_role: OrgRole }; Returns: string };
      /** NET-01-2: organizers add invited attendees (skips emails already in the event) and queue one event.invite per new row. Errors NW003, NW005, 22023, 23503, 23514. */
      import_invites: {
        Args: { event: string; rows: { name: string; email: string; company: string | null; group_id: string | null }[] };
        Returns: { submitted: number; added: number; skipped: number };
      };
      /** NET-01-2: owners/admins replace the event's join code; returns the new code. Errors NW003, NW005. */
      regenerate_join_code: { Args: { event: string }; Returns: string };
      /**
       * NET-01-5: owners/admins copy an event's settings, tag categories, tags, groups, group rules,
       * locations and meeting windows (shifted to the new dates, slots regenerated) into a new draft
       * event with a new join code. new_name null or blank means "<name> (copy)". Errors NW003 (staff),
       * NW005 (unknown event or another org), 23514 (dates).
       */
      duplicate_event: {
        Args: { source_event: string; new_name: string | null; new_slug: string; new_starts_on: string; new_ends_on: string };
        Returns: {
          event_id: string;
          tag_categories: number;
          tags: number;
          groups: number;
          group_rules: number;
          locations: number;
          windows: number;
          windows_skipped: number;
          slots: number;
        };
      };
      /**
       * NET-04-1: the people the caller may be recommended in an event (joined, not the caller, not hidden,
       * not blocked, group pair allowed, something in common, not already saved or skipped), with their tag ids per kind. Ordered by name,
       * id; page with .range(). Ranked by the app (scoreMatch). Error NW003 when the caller has not joined.
       */
      recommendation_candidates: {
        Args: { p_event: string };
        Returns: {
          attendee_id: string;
          name: string;
          company: string | null;
          job_title: string | null;
          photo_path: string | null;
          group_id: string | null;
          interest_ids: string[];
          offer_ids: string[];
          seek_ids: string[];
        }[];
      };
      /**
       * NET-04-5: the people the organizers pinned to the caller's group who may be shown to the caller
       * (joined, not hidden, not blocked, visible, group pair allowed, not saved or skipped). They need not match.
       * Error NW003 when the caller has not joined.
       */
      featured_people: {
        Args: { p_event: string };
        Returns: {
          attendee_id: string;
          name: string;
          company: string | null;
          job_title: string | null;
          photo_path: string | null;
          group_id: string | null;
          interest_ids: string[];
          offer_ids: string[];
          seek_ids: string[];
        }[];
      };
      /**
       * NET-04-5 (organizers, any role): what recommendation_candidates() would offer p_attendee, without their
       * private blocks, saves and skips. Errors NW003 (not an organizer of the event), NW005 (not a joined attendee).
       */
      preview_recommendation_candidates: {
        Args: { p_event: string; p_attendee: string };
        Returns: {
          attendee_id: string;
          name: string;
          company: string | null;
          job_title: string | null;
          photo_path: string | null;
          group_id: string | null;
          interest_ids: string[];
          offer_ids: string[];
          seek_ids: string[];
        }[];
      };
      /** NET-04-5 (organizers, any role): the pinned people featured_people() would show p_attendee. Errors NW003, NW005. */
      preview_featured_people: {
        Args: { p_event: string; p_attendee: string };
        Returns: {
          attendee_id: string;
          name: string;
          company: string | null;
          job_title: string | null;
          photo_path: string | null;
          group_id: string | null;
          interest_ids: string[];
          offer_ids: string[];
          seek_ids: string[];
        }[];
      };
      /**
       * NET-04-2: the caller's saved people who may still be shown (joined, not hidden, not blocked,
       * visible, group pair allowed), with tag ids per kind. Error NW003 when the caller has not joined.
       */
      saved_people: {
        Args: { p_event: string };
        Returns: {
          attendee_id: string;
          name: string;
          company: string | null;
          job_title: string | null;
          photo_path: string | null;
          group_id: string | null;
          interest_ids: string[];
          offer_ids: string[];
          seek_ids: string[];
        }[];
      };
      /**
       * NET-07-1: sends a chat message from the caller (derived from the session) to `p_recipient`. Needs a
       * non-cancelled meeting between them and no block. Error NW003 for every not-allowed case; 23514 when
       * the trimmed body is not 1-1000 characters; NW014 after 20 messages in a minute (NET-07-3). Returns
       * the message id.
       */
      send_message: { Args: { p_recipient: string; p_body: string }; Returns: string };
      /**
       * NET-07-1: the caller's chat threads in an event (people they exchanged messages or share a live
       * meeting with, still visible to them), newest message first. `last_*` are null before the first message.
       */
      my_message_threads: {
        Args: { p_event: string };
        Returns: {
          other_attendee_id: string;
          name: string;
          company: string | null;
          job_title: string | null;
          photo_path: string | null;
          last_body: string | null;
          last_from_me: boolean | null;
          last_at: string | null;
          unread_count: number;
          can_send: boolean;
        }[];
      };
      /** NET-07-2: the caller's own badge code in an event (for their badge QR), or null when they have not joined it. */
      my_badge_code: { Args: { p_event: string }; Returns: string | null };
      /**
       * NET-07-2: the caller's saved contacts in an event with name, company, title, photo path, links, their
       * private note and source. Never an email, badge code, user id or bio. Empty for anyone who has not joined.
       */
      my_contacts: {
        Args: { p_event: string };
        Returns: {
          contact_id: string;
          attendee_id: string;
          name: string;
          company: string | null;
          job_title: string | null;
          photo_path: string | null;
          links: Json;
          note: string | null;
          source: "qr" | "meeting";
          saved_at: string;
        }[];
      };
      /**
       * NET-07-3. Signed-in users: records one wrong badge code for the caller (the app calls it after
       * save_contact_by_badge answers NW005). save_contact_by_badge raises NW015 after 10 in 15 minutes.
       * Error NW003.
       */
      record_badge_failure: { Args: Record<PropertyKey, never>; Returns: undefined };
      /**
       * NET-04-3: the caller saves ('saved'), skips ('skipped'), unsaves ('unsaved') or undoes a skip
       * ('unskipped') for another attendee of the same event. A target in another event, unknown, not joined, blocked or hidden raises
       * NW005 (same answer for all). Errors: NW003, NW005, 22023.
       */
      set_recommendation_action: {
        Args: { p_event: string; p_other: string; p_action: "saved" | "skipped" | "unsaved" | "unskipped" };
        Returns: undefined;
      };
      /**
       * NET-07-5: the caller rates their side of a finished meeting: useful or not, with an optional note
       * (up to 1,000 characters, stored trimmed). Saving again replaces the rating. Returns the feedback id.
       * Errors: NW003 (not yours or not signed in), NW004 (cancelled), NW018 (slot has not ended), 22023 (no rating),
       * 23514 (note too long).
       */
      save_meeting_feedback: {
        Args: { p_meeting: string; p_useful: boolean; p_note?: string | null };
        Returns: string;
      };
      /**
       * NET-07-5: either attendee says whether a finished meeting happened. The answer is kept on the caller's own
       * feedback row and sets the meeting status (held if anyone says it did, no_show otherwise; an organizer's mark
       * is not overwritten). Returns the meeting status afterwards. Errors: NW003, NW004, NW018, 22023.
       */
      set_meeting_happened: {
        Args: { p_meeting: string; p_happened: boolean };
        Returns: MeetingStatus;
      };
      /**
       * NET-07-5: organizers of the event (any org role): how many meetings ended, were held, were no-shows or are not
       * marked yet, and how many ratings were useful. The useful / not useful split is null below 3 ratings. Never notes
       * or who rated. One row. Error NW003 for anyone else.
       */
      meeting_outcome_summary: {
        Args: { p_event: string };
        Returns: {
          meetings_ended: number;
          meetings_held: number;
          meetings_no_show: number;
          meetings_unmarked: number;
          ratings: number;
          ratings_useful: number | null;
          ratings_not_useful: number | null;
        }[];
      };
      /**
       * NET-03-5: replaces the caller's onboarding answers for the event. The chosen options' tags become
       * interests; tags of answers no longer given are removed (unless another chosen option gives them);
       * archived tags are skipped. Errors: NW003, NW005, NW010, NW021, NW022, 22004.
       */
      set_my_onboarding_answers: {
        Args: { event: string; option_ids: string[] };
        Returns: undefined;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type Schema = Database["networking"];

export type Tables<T extends keyof Schema["Tables"]> = Schema["Tables"][T]["Row"];
export type TablesInsert<T extends keyof Schema["Tables"]> = Schema["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof Schema["Tables"]> = Schema["Tables"][T]["Update"];
export type Views<T extends keyof Schema["Views"]> = Schema["Views"][T]["Row"];
