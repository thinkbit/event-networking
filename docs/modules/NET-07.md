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
Contacts, QR badge and notes (`/contacts`), organizer-side tools, notifications and an unread badge in the sidebar.
