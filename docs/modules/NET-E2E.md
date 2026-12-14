# NET-E2E: end-to-end journeys

The six journeys of [JOURNEYS.md](../../JOURNEYS.md) as Playwright tests (`npm run test:journeys`, config `playwright.journeys.config.ts`; how to run them: README, "Journey tests"). CI runs them in the `journeys` job. Fake data only.

## Who plays whom (the seed has no "Bea" or "Sam")

| Journey cast | Seed account |
|---|---|
| Olivia (owner), Paolo (staff), organizer of another org | `organizer01@`, `organizer02@`, `organizer03@example.com` |
| Bea (buyer) | journey 2: `attendee11@example.ph` (invited, joins in the test); journeys 3 and 5: `attendee01@`; journey 4: `attendee03@` |
| Sam (seller) | journeys 2, 3, 5: `attendee02@`; journey 4: `attendee04@` |
| Gia (sponsor) | `attendee05@` (Sample Cloud Sponsor) |

The seed has 4 tables (the journey text says 6), and Sam does not offer Cloud hosting in the seed: journey 2 lets him add it, and journey 3 takes one table out of use while it fills the others (restored afterwards). Journey 1 creates its own event; the others use the seed event, shifted so day 1 is tomorrow.

## Status of every step

| Journey (file) | Steps passing | Steps marked | 
|---|---|---|
| 1. `organizer-setup` | 2, 3, 4, 6, 7, 8 | 1: expected failure, [#89](https://github.com/thinkbit/event-networking/issues/89). 5: skipped, NET-05-5 (break inside a window, not merged). 8 (rules part, "8b"): expected failure, [#90](https://github.com/thinkbit/event-networking/issues/90) |
| 2. `join-and-match` | 1 to 6 | none |
| 3. `book-meeting` | 1, 2, 3 (screen), 4, 5, 6 and the accept-side guard (3b) | 3 (forced call, "3a"): expected failure, [#91](https://github.com/thinkbit/event-networking/issues/91) |
| 4. `chat-and-contacts` | 1 to 6 (step 5 moves the slot into the past to let time pass) | none |
| 5. `safety` | 1 to 5 | 5 (also hidden for Bea who has a meeting, "5b"): expected failure, [#92](https://github.com/thinkbit/event-networking/issues/92) |
| 6. `organizer-results` | 1 to 5 | 6: expected failure, [#93](https://github.com/thinkbit/event-networking/issues/93) |

Observed, not a journey step: the "Visibility saved." message of the visibility form does not stay on screen after saving (the value is saved), so journey 5 reads it from the database.
