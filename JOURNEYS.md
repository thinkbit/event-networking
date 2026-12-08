# Event Networking & Meetings: key user journeys

Six end-to-end journeys that cross module boundaries. Use them for demo rehearsal, exploratory testing and Playwright specs. All people, companies and emails are fake (`@example.com`), per RA 10173. They use the seed event (join code `EXPO2026`, invite-only, Asia/Manila).

Fake cast used below:

- Organizer (owner): Olivia Tan (`organizer01@example.com`)
- Organizer (staff): Paolo Diaz (`organizer02@example.com`)
- Buyer: Bea Ramos (`delegate01@example.com`), Sample Agency
- Seller: Sam Uy (`delegate02@example.com`), Sample Startup
- Sponsor: Gia Flores, Sample Sponsor Co.
- Platform admin: a ThinkBIT support account (read-only)

---

## 1. Organizer sets up the event, people and schedule

Modules: NET-01, NET-03, NET-05

1. Olivia signs in with an email code and creates the event "Sample Tech Expo 2026" for Dec 10–11, venue "Sample Convention Hall", time zone Asia/Manila.
   Expected: the event is a draft in `/organize/events`.
2. She adds tag categories Industry and Topic with 5 tags each, and groups buyer, seller, sponsor, speaker.
3. In the rules grid she allows buyer↔seller, buyer↔sponsor, buyer↔speaker and seller↔speaker.
   Expected: seller↔seller and sponsor↔sponsor stay off.
4. She adds a window on Dec 10, 09:00–12:00, 15-minute slots, and 6 tables.
   Expected: 12 slots on Dec 10.
5. (After NET-05 Stretch, optional) She adds a break 10:30–10:45 inside the window.
   Expected: 11 slots on Dec 10, none inside the break.
6. She imports a CSV of 12 attendees, one with a bad email and one duplicate.
   Expected: the report shows 10 added, 1 invalid, 1 duplicate; 10 invited attendees appear; 10 queued invites in the outbox.
7. She opens the event (status open) and copies the join code.
8. Paolo (staff) signs in.
   Expected: he can view the event and invite list but cannot change status, rules or roles.

Playwright: `e2e/organizer-setup.spec.ts`

---

## 2. Attendee joins on a phone and gets matches

Modules: NET-02, NET-03, NET-04

1. On a 375 px phone, Bea signs in with her invited email and enters `EXPO2026`.
   Expected: she joins and lands on her profile with a low completeness score.
2. She adds title, company, bio and a photo.
   Expected: the meter rises and names what is still missing.
3. She picks interests (Cloud, Fintech) and seeks (Cloud hosting).
4. She opens `/recommendations`.
   Expected: Sam (seller, offers Cloud hosting) is near the top with the reason "Offers Cloud hosting, which you look for"; no other buyers appear.
5. She saves Sam and skips another person.
   Expected: Sam is in Saved; the skipped person is gone from the list.
6. Someone not on the invite list tries `EXPO2026`.
   Expected: the NW007 invite-only message; they do not join.

Playwright: `e2e/join-and-match.spec.ts`

---

## 3. Two attendees book a meeting without double-booking

Modules: NET-06, NET-05, NET-04

1. Bea opens Sam's profile from Saved and requests Dec 10, 09:15 with a short message.
   Expected: pending in Bea's sent list and Sam's inbox.
2. Sam accepts.
   Expected: a scheduled meeting at 09:15 with an assigned table, on both agendas; queued reminders in the outbox.
3. Another buyer requests Sam at 09:15.
   Expected: 09:15 shows as busy for Sam and cannot be picked; a forced API call fails with NW001.
4. All 6 tables are taken at 09:30 and Sam accepts a request for 09:30.
   Expected: NW002 "All meeting tables are taken", no meeting is created.
5. Bea proposes a new time, 10:00; Sam accepts.
   Expected: the meeting moves to 10:00, 09:15 is free again for both.
6. A seller requests another seller.
   Expected: no Request button; a forced API call fails with NW003.

Playwright: `e2e/book-meeting.spec.ts`

---

## 4. Chat, meet and swap contacts

Modules: NET-07, NET-06

1. Before the meeting is accepted, Bea opens Sam's profile.
   Expected: no Message button.
2. After acceptance, Bea sends "See you at the table".
   Expected: Sam sees it within 5 seconds with an unread count of 1.
3. At the table, Sam scans Bea's badge QR.
   Expected: Bea appears in Sam's My contacts; scanning again adds nothing.
4. Sam adds a private note and downloads Bea's vCard.
   Expected: the note is visible only to Sam; the vCard has no email.
5. (After NET-07 Stretch, optional) After 10:15, both mark the meeting as held and Bea rates it useful.
6. Olivia opens the meetings table.
   Expected: she sees the meeting but cannot read their messages or Sam's note.

Playwright: `e2e/chat-and-contacts.spec.ts`

---

## 5. Safety: hide, block and report

Modules: NET-02, NET-04, NET-06, NET-07

1. Sam sets his visibility to matches.
   Expected: he disappears from the directory for attendees he does not match, but still shows for Bea.
2. (After NET-02 Stretch, optional) Bea blocks another attendee.
   Expected: they disappear from each other's directory and recommendations; requests and messages between them fail with NW003.
3. (After NET-02 Stretch, optional) Bea reports a profile as spam with a note.
   Expected: the reported person is not told; Olivia sees it in the review queue.
4. (After NET-02 Stretch, optional) Olivia marks the report actioned and removes that attendee.
   Expected: they lose access to the event's directory, requests and messages.
5. Sam sets visibility to hidden.
   Expected: he is gone from the directory and search for everyone but organizers; his existing meetings stay.

Playwright: `e2e/safety.spec.ts`

---

## 6. Organizer reviews results and exports

Modules: NET-08, NET-06, NET-07

1. Olivia opens `/organize` for the event.
   Expected: attendees joined, profiles completed, requests sent, acceptance rate, meetings booked and held, for all days and per day.
2. She filters the meetings table to Dec 10, sponsor group, and marks one meeting no-show.
   Expected: the held and no-show counts update.
3. She exports attendees, meetings and feedback as CSV.
   Expected: times are in Asia/Manila, no messages or contact notes, formula-like cells are escaped; an audit_log row per export.
4. (After NET-08 Stretch, optional) She opens Gia's sponsor lead report.
   Expected: people Gia met or scanned, with only the notes Gia chose to share; downloadable as CSV with no emails.
5. Paolo (staff) tries to export.
   Expected: the export is not available to him; a direct call returns 403.
6. An organizer from another org opens this event's dashboard URL.
   Expected: not-found.

Playwright: `e2e/organizer-results.spec.ts`
