# Messaging & contacts (NET-07)

## Stage 1: Core (messaging)

Chat between two attendees opens once they share a meeting that is not cancelled. Contacts and the QR badge (`/contacts`) are not part of this stage.

### Screens
- **`/messages`**: the caller's conversations in the current event, **newest message first**, each with the other person (photo or initials, title, company), the last message (`You: ` prefix for your own), its time in the event time zone and an **unread badge** (`99+` beyond 99, with a screen-reader label). People you have an accepted meeting with but no messages yet are listed last, with "No messages yet. Say hello!". The page refreshes itself every 5 s while the tab is visible. Empty states: no event joined, no conversations yet (links to `/recommendations`).
- **`/messages/<attendee id>`**: one conversation (`role="log"`, `aria-live="polite"`), my messages on the right, theirs on the left, time per message and "Read" under my messages the other person opened. The composer has a label, a live counter (`n / 1,000`), Ctrl/Cmd+Enter to send, and keeps your text if sending fails. When messaging is closed (the only meeting was cancelled) the history stays readable and the composer is replaced by a notice. An id that is not a uuid, is from another event, is yourself, is not visible to you (block, removed) or has no open thread and no history is a plain 404.
- **Message button**: on a profile (`/directory/<id>`) the **Message** button shows only when `can_message()` is true, that is, a non-cancelled meeting exists and nobody blocked anybody. Otherwise the card says you can message once the meeting is accepted.

### How it works
- **Opening a thread** = an accepted (non-cancelled) meeting: `networking.has_accepted_meeting()` / `can_message()` (data foundation). Cancelling the only meeting closes the thread for sending; scheduled, held and no-show meetings keep it open.
- **Sending**: `networking.send_message(p_recipient, p_body)` (SECURITY DEFINER). The sender is derived from the session (`my_attendee_id`), never posted. **Every not-allowed case is `NW003`** (no meeting, block either way, recipient not joined or unknown, yourself, anon-ish) so nothing leaks about why. The body is normalized (CRLF to LF) and trimmed; `23514` when it is not 1 to 1,000 characters. Migration `20261210161506_messaging_core.sql` also lowers the table limit `messages_body_length` from 2,000 to **1,000** and rejects whitespace-only bodies (spaces, tabs, newlines). The old insert policy still works for direct inserts (`42501` without a meeting) but the app only uses the RPC.
- **Thread list**: `networking.my_message_threads(p_event)` (SECURITY INVOKER, so `messages` and `meetings` stay behind their own RLS; people come from `attendee_directory`, so a blocked or removed person drops out). Columns: other attendee, name, company, title, photo path, last message body / sender-is-me / time, unread count, `can_send`.
- **Mark read**: the recipient updates `read_at` (policy `messages_update_recipient`; trigger `messages_guard` allows nothing else). The open thread's first poll does it, and every poll afterwards, so opening a thread drops the unread count.
- **Delivery within 5 seconds: polling.** The open thread calls the server action `pollThread` every `POLL_INTERVAL_MS` = **3 s** while the tab is visible (and at once when it becomes visible again); a send returns the fresh thread, so the sender sees their message immediately. Polls never drop messages (`mergeMessages` unions by id), one request at a time. Supabase Realtime is not used: it would need the table in the publication and a second authorization path, and polling meets the 5 s goal with RLS as the only check.
- **Plain text**: bodies render through React text nodes with `whitespace-pre-wrap`; markup, markdown and links are shown as typed. Control characters (including NUL) are removed on the server.
- **Privacy**: only the two people read a thread (RLS); organizers and platform admins cannot (see `rls_test.sql`); no emails are written for messages.

### Server code
- `src/lib/domain/messages.ts`: `MESSAGE_MAX_LENGTH`, `POLL_INTERVAL_MS`, `sendMessageInput` / `threadInput` (zod), `normalizeMessageBody`, `sendErrorMessage`, `mergeMessages`, `countUnread`, `sortThreads`, `previewText`, `formatMessageTime`, row mappers.
- `src/lib/attendee/messages.ts` (server-only): `loadThreads`, `loadChatPartner` (from `attendee_directory`), `loadThreadMessages` (newest 200), `markThreadRead`, `canMessage`, `myAttendeeId`.
- `src/app/(app)/messages/actions.ts`: `sendMessage`, `pollThread`. `src/components/messages/`: `thread-view.tsx`, `auto-refresh.tsx`.

### Tests
- Unit: `src/lib/domain/messages.test.ts` (body rules incl. emoji and whitespace, merge/sort/unread/preview/time formatting, polling budget), `src/components/messages/thread-view.test.tsx` (plain-text rendering, live log, composer vs closed notice).
- SQL: `supabase/tests/messaging.test.sql` (43 checks: sending, trimming, NW003 for no meeting / self / unknown / invited / null / organizer / third party / block both ways / cancelled meeting, anon denied, 1,000-character limit with emoji, empty and whitespace-only bodies, thread list order / last message / unread / can_send, only the recipient marks read, privacy).

### Not in this stage
Organizer-side tools, notifications and an unread badge in the sidebar. (Contacts, the badge QR, notes and vCards came in stage 2, below.)

## Stage 2: Complete (badge, contacts, vCard)

Builds on stage 1 (`feat/net-07-1`). Migration `20261210162907_contacts_complete.sql`: no new tables, so no new RLS policies (the `contacts` table already has owner-only select / insert / update / delete and a guard that lets only `note` change).

### Screens
- **`/contacts/badge`** (My badge): the attendee's name and title, a **QR code** and, under it, the badge code in text for people who cannot scan. The QR encodes a link, `<site>/contacts/add?code=<badge code>`, so any phone camera opens it. The site is `NEXT_PUBLIC_SITE_URL`, or the request's own origin when it is unset. The QR is inline SVG drawn from the module matrix of the `qrcode` library (MIT), always dark on light so it scans in dark mode (the `qr-ink` / `qr-paper` tokens in `globals.css` have the same value in light and dark on purpose; the UI guard forbids literal colours). Pages use the shared `Page` / `PageHeader` (NET-UI). States: no event joined, badge not found.
- **`/contacts/add`** (Add contact): one field, "Badge code or link" (the bare 32-character code or the whole link, any case). Opened from a scanned QR the field is pre-filled and the page asks "Save this contact?"; **nothing is saved until the button is pressed**, so opening a link never adds anybody. A bad or unknown code is explained in plain words (`NW005`), saving yourself or someone who blocked you (either way) says "You cannot save this person" without saying why (`NW003`). Saving the same badge twice changes nothing and never duplicates (unique `(owner, contact)` plus the upsert in `save_contact_by_badge()`; a rescan without a note keeps the note). If the badge is for another event the caller joined, that event becomes the current one.
- **`/contacts`** (My contacts): people the caller saved, by name, with photo or initials, title, company, a **source** badge (Scanned badge / Met in a meeting), safe http(s) links, a **private note** and a **vCard** button. Notes are edited in place (up to 2,000 characters, plain text, empty clears it, a failed save keeps what was typed). Empty states: no event joined; no contacts yet (links to Add contact). `loading.tsx` and `error.tsx` cover the three screens.

### Rules
- **Private notes**: `contacts` is readable, editable and deletable only by its owner (RLS). The saved person, other attendees, organizers and platform admins read nothing (SQL tests).
- **vCard** (`/contacts/<attendee id>/vcard`, a route handler): vCard 3.0 with `FN`, `N`, `ORG`, `TITLE` and one `URL` per http(s) link. There is **no email parameter in the builder** and the contact list comes from `my_contacts()`, which never returns one, so an email cannot be in a download; the owner's note is not included either. Text is escaped and URLs are re-serialized (`new URL().href`), so no stored value can add a property; lines are folded at 75 octets; the file name is ASCII. The id must be in the caller's own contact list for the current event (otherwise a plain 404; 401 signed out); the response is `no-store`.
- **Held meetings add contacts**: trigger `meetings_add_contacts` (on insert or when `status` becomes `held`, for example through `mark_meeting_outcome()`) saves each attendee for the other with source `meeting`. It keeps an existing contact and its note, skips blocked or removed people, does nothing for `no_show` or `cancelled`, and holds meetings that already exist get their contacts in a one-time backfill in the migration.
- **Visibility**: scanning in person overrides directory visibility (a `hidden` attendee can be saved by badge), so `my_contacts()` is SECURITY DEFINER, answers only for the caller's own contacts and returns name, company, title, photo path and links only. Blocked and removed people leave the list.
- **Own badge code**: `my_badge_code(event)` answers only for the caller. The app never reads `attendees` for it (it holds emails and badge codes; `data-access.test.ts` enforces this).

### Server code
- `src/lib/domain/contacts.ts` (`extractBadgeCode`, `badgeLink`, `saveContactInput`, `updateNoteInput`, `normalizeNote`, `saveContactErrorMessage`, `toContact`), `src/lib/domain/vcard.ts` (`buildVCard`, `escapeVCardText`, `foldLine`, `vcardFilename`).
- `src/lib/attendee/contacts.ts` (`loadMyBadgeCode`, `loadContacts`), `src/app/(app)/contacts/actions.ts` (`saveContactByCode`, `updateContactNote`), `src/app/(app)/contacts/[id]/vcard/route.ts`, `src/components/contacts/` (`qr-code`, `note-editor`, `add-contact-form`).
- Dependency: `qrcode` (MIT; its dependencies `dijkstrajs`, `pngjs` and `yargs` are MIT too) and `@types/qrcode` (dev, MIT).

### Tests
- Unit: `src/lib/domain/contacts.test.ts`, `src/lib/domain/vcard.test.ts` (fields, no email, escaping and injection, folding, file names), `src/components/contacts/contacts.test.tsx` (QR markup, plain-text notes, form), `src/app/(app)/contacts/[id]/vcard/route.test.ts` (download, 401, 404, 500).
- SQL: `supabase/tests/contacts.test.sql` (60 checks: own badge code only; save by badge, no duplicates, notes kept, NW005 / NW003 cases, hidden attendee; private notes, safe columns, note limit, guard; blocked and removed people; held meeting adds both contacts, keeps notes, no-show / blocked add none, with a control that the same meeting does add both without the block; scan after a held meeting becomes `qr`, keeps its note and is "both" in sponsor leads, scan before a held meeting stays `qr`, the source cannot be edited by users).
- The QR was also decoded back to its link in a one-off check with `jsqr` (not a project dependency).

### Not in this stage
Scanning with the in-app camera (phones scan the QR with their camera app, which opens the link), removing a contact, exporting all contacts at once, organizer-side tools.

### Interaction with sponsor leads (NET-08-5)
A held meeting saves the pair as a `meeting` contact, and a pair has one contact row (`contacts_pair_key`). Sponsor leads count a scan only for source `qr` (the held meeting itself is read from `networking.meetings`), so the two ways in must not hide each other:
- **Scan, then meeting held:** the existing `qr` contact is kept (the trigger does nothing on conflict).
- **Meeting held, then scan:** `save_contact_by_badge()` (replaced in the stage-2 migration) now sets `source = 'qr'` on conflict and keeps the note, so the scan counts. The other person's contact stays `meeting`. The guard trigger only restricts `authenticated`/`anon`; this function is SECURITY DEFINER, and users still cannot edit `source` themselves.
Either way the sponsor leads report shows the person once, as "both". The "both ways at once" case in `supabase/tests/sponsor_leads.test.sql` keeps its original order (meeting first) and makes the scan through `save_contact_by_badge()` as the sponsor instead of inserting a row directly; `contacts.test.sql` covers both orders.

## Stage 3: Test (security check and fixes)

Builds on stages 1 and 2. Migration `20261210191046_messaging_contacts_security.sql` adds one table, `badge_failures` (RLS on, owner-only select, no direct writes), and the fixes below.

### Security check of this module's code
- **Sign-in first.** Every server action (`sendMessage`, `pollThread`, `saveContactByCode`, `updateContactNote`) calls `requireUser()` before it reads its input or the database; the vCard route answers 401 before it loads anything and is GET only. `src/app/(app)/messages/security-guard.test.ts` checks this for every exported action, so a new one cannot skip it.
- **Server-side validation.** zod checks every input: uuids for events, people and contacts; message bodies 1 to 1,000 characters after normalizing (CRLF to LF, control characters removed, trimmed; emoji count as one); badge codes 32 hex characters (bare or inside a badge link); notes up to 2,000 characters. Nothing invalid reaches the database (unit tests check the RPC is never called). The database checks the same limits again.
- **Who is "me".** The sender of a message and the owner of a contact always come from the session (`my_attendee_id`), never from the client; extra fields sent by a client are ignored.
- **Errors never leak data.** Users see fixed texts (`errorMessage`, `sendErrorMessage`, `saveContactErrorMessage`); database text never passes through. A refused send says the same thing for "no meeting" and "blocked", and an unknown badge, a badge from another event and a removed attendee's badge are the same `NW005 unknown badge`.
- **Plain text.** Messages render as React text; the e2e test sends HTML and checks nothing is rendered or run.

### Fixes (each has a test that fails without it)
| Problem | Fix | Test |
|---|---|---|
| Message sending had no rate limit. | A `BEFORE INSERT` trigger on `messages` allows **20 messages per minute per sending attendee** (all threads together) and answers **`NW014`** after that. It covers `send_message()` and direct inserts, and counts under a per-sender advisory lock, so parallel sends cannot both get past it. A forged sender is not counted (RLS refuses it with 42501, and the caller learns nothing about someone else's sending). | `messaging_contacts_security.test.sql` section 6; `messages/actions.test.ts` (NW014 message) |
| A direct insert could set `created_at` to any date: a message dated 2099 stayed at the top of the other person's list, and a backdated one escaped the rate-limit window. | For signed-in callers the trigger sets `created_at = now()`. Seeds and maintenance scripts (no signed-in user) keep their values. | section 6 ("message time") |
| Wrong badge codes were not rate-limited. | `record_badge_failure()` + `badge_failures`, like the join limit (NET-01-3): the app records a failure after `NW005`; once a user has **10 wrong codes in 15 minutes**, `save_contact_by_badge()` answers **`NW015`** for every code, valid or not, checked before the lookup. Counted per user, across events. `NW003` (yourself, a block) is a valid code and is not counted. | section 5; `contacts/actions.test.ts` |
| An attendee could insert a contact with source `qr` for anyone they could see, without the badge code. It counted as "scanned" in sponsor leads (NET-08-5) and skipped the badge limit. | Policy `contacts_insert_owner` is replaced by `contacts_insert_none`. Contacts come only from `save_contact_by_badge()` (qr) and the held-meeting trigger (meeting); the app never inserted them directly. | section 8 |
| vCard text kept the Unicode line breaks U+2028, U+2029 and NEL (U+0085) raw. Readers that split lines the Unicode way (JavaScript `^`/`$`, Python `splitlines()`) would read the rest of a name as a new property. | `escapeVCardText()` writes them as `\n`, like CR and LF. | `src/lib/domain/vcard-escaping.test.ts` |

### Badge codes
32 hex characters from `gen_random_uuid()` (a version 4 UUID from the strong random generator): 122 random bits, about 5 × 10^36 codes, unique per attendee, readable only by their owner and organizers, and not editable by attendees. With the rate limit, guessing one is impractical. Known limit (same as NET-01-B01 for join codes): a client that calls `save_contact_by_badge()` directly and never calls `record_badge_failure()` is not counted, because a raising function cannot keep what it wrote; the code length is the main protection there.

### Tests
- SQL: `supabase/tests/messaging_contacts_security.test.sql` (109 checks): (1) only the two people of a meeting read, send, insert or mark read in their thread; another attendee, someone with a meeting with only one of them, organizers (owner and staff, also when the organizer is an attendee), platform admins, invited attendees and anon cannot; (2) a contact note is visible, editable and deletable only by its writer (not the saved person, other attendees, organizers, platform admins or anon); (3) unknown, other-event, removed and wrong-case badge codes fail with `NW005`, with identical errors; (4) badge code format, uniqueness, randomness (2,000 fresh codes) and privacy; (5) the badge-guess limit; (6) the message limit and server-side times; (7) a block in either direction stops `send_message`, direct inserts and `can_message` both ways in the same transaction, the meeting stays scheduled, and unblocking reopens the thread; (8) no direct contact inserts, while badge saves and held meetings still add contacts.
- Unit: `src/app/(app)/messages/actions.test.ts` (sign-in first, server-side length and uuid checks, no sender id, fixed error texts incl. NW014), `src/app/(app)/contacts/actions.test.ts` (failure recorded only for NW005, NW015 message, code and note validation), `src/lib/domain/vcard-escaping.test.ts` (names with commas, semicolons, CR/LF/CRLF, backslashes and Unicode line breaks read back unchanged with a small RFC 6350 reader; structured `N`/`ORG` keep their components; folding never breaks an escape; ASCII file names), `src/app/(app)/messages/security-guard.test.ts` (static checks above).
- End to end: `e2e/messaging.spec.ts` (375 px and 1440 px). Attendee 01 requests a meeting with 04, 04 accepts, opens the chat from 01's profile and sends a message written as HTML; 01 sees the thread as unread in `/messages`, opens it and reads the message as plain text; the list then shows it as read. The test cancels the meeting at the end so it can run again.

### Not in this stage
A rate limit at the API gateway for direct RPC calls (see the known limit above), and the thread-list link name, which reads "Sample Attendee 04 , 2 unread messages" with a space before the comma (left for NET-07-4 Polish).
