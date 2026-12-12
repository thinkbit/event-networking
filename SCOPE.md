# Event Networking & Meetings — SCOPE

**One-liner:** A multi-tenant networking app for Philippine events: attendees say what they offer and what they look for, get matched with the right people, and book 1:1 meetings at a table and time that never clash.

**Benchmark (scope only; do not copy branding, text or UI):** Brella and Eventify's matchmaking app.

## Users
| Role | Needs |
|---|---|
| Organizer: owner / admin (per organization) | Set up events, invite attendees, define tags, attendee groups and who may meet whom, set meeting times and tables, see results |
| Organizer: staff | Run the event day: check meetings, mark no-shows, help attendees |
| Attendee | Join with a code or invite, build a profile, see recommended people, request and accept meetings, chat once a meeting is accepted, save contacts by QR |
| Sponsor / exhibitor (an attendee group) | Meet the right buyers, get a lead list after the event |
| Platform admin (ThinkBIT) | Support across organizations; read-only |

## Core loop
Join event → pick interests, offers and looking-for → see ranked matches with the reason → request a meeting in a free slot → the other person accepts → a free table is assigned automatically → chat and meet → save the contact.

## Modules (each has 4 stages: Core, Complete, Test, Polish, plus an optional Stretch; app-wide security and end-to-end journeys are separate project tasks)
| Key | Module |
|---|---|
| NET-01 | Events & organizers (events, roles, invites, join code) |
| NET-02 | Profiles & directory (profile, photo, search, visibility) |
| NET-03 | Interests & intents (tags, offer / look for, attendee groups and meeting rules) |
| NET-04 | Matchmaking (rule-based score with reasons, save and skip) |
| NET-05 | Slots & locations (meeting windows, tables, availability) |
| NET-06 | Meeting requests (request, accept, auto table, agenda, no double-booking) |
| NET-07 | Messaging & contacts (chat after acceptance, QR contact exchange, notes) |
| NET-08 | Organizer dashboard (KPIs, meetings table, no-shows, exports, sponsor leads) |

The stage-by-stage goals are in each GitHub issue (`[NET-04-2]` = module NET-04, stage 2).

## Out of scope for now
AI or machine-learning matching (matching is rule-based and explainable), video meetings, native mobile apps, ticketing and payments, real email or push sending (everything goes to the `outbox` table), calendar sync.

## Tech
- Next.js (App Router) + TypeScript + Tailwind + shadcn/ui, deployed on Netlify (production from the `release` branch)
- Supabase: schema `networking`, Auth (email code + Google), Storage for profile photos, RLS on every table
- Multi-tenant like the Membership System: events belong to an organization, and every event's rows are tied to that event (composite keys on `event_id`), so data can't cross events or organizations. RLS and helper functions enforce it; other attendees are read only through the `attendee_directory` view, which never exposes emails. The data foundation, helper functions, `join_event` and `accept_meeting_request` RPCs are pre-built (see README "Data model").
- The database itself prevents double-booking: one meeting per attendee per slot, one meeting per table per slot.
- **Fake seed data only. No real attendee or personal data (RA 10173).**

## Demo script
Organizer creates an event with tags, groups and two meeting windows → two attendees join on their phones and pick tags → each sees the other in Recommended with the reason → one requests a 10:30 meeting → the other accepts → a table is assigned and both agendas update → they chat → one scans the other's QR to save the contact → the organizer dashboard shows 1 meeting booked.
