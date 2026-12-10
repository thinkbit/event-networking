# Matchmaking (NET-04)

## Stage 1: Core

**Screen:** `/recommendations` ("Recommended for you"): the top 20 people the signed-in attendee may meet, best match first, each card with the reasons in plain words. Cards link to the person's profile (`/directory/<id>`). Empty states: no event joined, no tags picked yet (links to `/profile`), no matches yet (links to `/directory`).

### Score: `scoreMatch(a, b, rules?, weights?)` (`src/lib/domain/matching.ts`)

`a` is the viewer. Returns `{ score, reasons[] }`; `matchScore` is kept as an alias.

| Factor | Reason kind | Points (default) | Plain words |
|---|---|---|---|
| Shared interests | `shared_interest` | 10 per tag | You are both interested in AI |
| A offers what B seeks | `a_offers_b_seeks` | 20 per tag | Looks for Payments, which you offer |
| B offers what A seeks | `b_offers_a_seeks` | 20 per tag | Offers Cloud hosting, which you look for |
| Groups may meet | `group_pair` | +5, only when the event has group rules and something else matched | Your attendee groups are meant to meet |

- Score 0 and no reasons when it is the same attendee or the group rules forbid **both** directions (no rules = every pair may meet). A pair with nothing in common scores 0 too, so it is never recommended.
- Symmetric: `scoreMatch(a, b).score === scoreMatch(b, a).score`; only the two offer/seek reasons swap.
- `rankRecommendations()` orders by score (high first); **equal scores are ordered by name** (case and accents ignored), then id, so the list is the same on every reload.

### Who may appear: `networking.recommendation_candidates(p_event)`

Migration `20261210082020_recommendation_candidates.sql`. One SECURITY DEFINER RPC, **no new tables** (so no new RLS policies). It returns a person only when they have joined, are not the caller, are not `hidden` (even if they once shared a request with the caller), are not blocked either way, their groups may meet in either direction, they share something (`_is_match`, the DB twin of `scoreMatch() > 0`) and they are visible to the caller (`_attendee_visible_to`). Columns: id, name, company, job title, photo path, group id and tag ids per kind: never email, user id, badge code or bio. Callers who have not joined the event get `NW003`; `anon` cannot execute it. Ordered by name, id; the app pages with `.range()`.

The app then ranks the rows with `buildRecommendations()` (`src/lib/domain/recommendations.ts`), which recomputes the score with `scoreMatch()` (so a pair the groups forbid or a score of 0 is dropped a second time) and keeps the top 20.

### Server code
- `src/lib/attendee/recommendations.ts`: `loadRecommendations({ eventId, attendeeId })` (server-only). The event id is validated with zod (`recommendationParamsSchema`: uuid, limit 1-20, default 20); "me", group rules and tag names are read under RLS.
- `src/lib/domain/recommendations.ts`: `recommendationParamsSchema`, `candidateToMatchAttendee`, `buildRecommendations`.

### Tests
- Unit: `src/lib/domain/matching.test.ts`, `src/lib/domain/recommendations.test.ts` (every factor, symmetric cases, no tags, name ordering, top 20, forbidden group pairs).
- SQL: `supabase/tests/recommendations.test.sql` (22 checks: exact result sets, self, group rules, hidden incl. with a shared request, matches-only, blocks both ways, invited attendees, no tags, no private columns, NW003 for non-attendees / other events, anon denied).

### Not in this stage
Save and skip (stage 2), organizer weights and pinned recommendations (`/organize/matchmaking` stays a placeholder).

## Stage 2: Complete

**Screens:** `/recommendations` (Save and Skip on every card, a Saved link, "Show skipped people again") and `/recommendations/saved` (saved people with their reasons, **Request meeting** and Unsave). Both have a loading skeleton (`recommendations/loading.tsx`), an error state with Try again (`recommendations/error.tsx`) and empty states:

| Situation | Empty state |
|---|---|
| No event joined | Join an event |
| No tags picked | "Add tags to get matches": lists Interests, What you offer, What you look for, links to `/profile` |
| Matches exist but all were skipped | "You have seen everyone for now" + show skipped again |
| Tags picked, nobody matches | "No matches yet" + Edit your tags / Browse people |
| Nothing saved | "Nobody saved yet" |

### Skip, save, unsave
- Stored in `networking.recommendation_actions` (one row per attendee and person; the latest choice wins), written by the server action `updateRecommendation()` (`src/app/(app)/recommendations/actions.ts`): `save` / `skip` upsert, `unsave` deletes the caller's save. `restoreSkipped()` deletes the caller's skips. Input is validated with zod (`recommendationActionSchema`); "me" is `my_attendee_id(event)`, never an id from the client.
- **Private:** the table's policies allow an attendee to read/delete only their own rows; organizers, other attendees, platform admins and `anon` read nothing. Migration `*_recommendation_actions.sql` also tightens insert/update: the other person must be visible to the caller (`can_see_attendee`), so a hidden, invited or other-event attendee cannot be saved or skipped.
- `recommendation_candidates()` now leaves out everyone the caller saved or skipped. `saved_people(event)` returns the caller's saved people who may still be shown (joined, not hidden, not blocked, visible, group pair allowed); someone who blocks or hides from you, leaves the event, or whose group can no longer meet yours drops out of the saved list. The app ranks them with `buildSavedList()` (score 0 is kept, with no reasons).
- **Request meeting** is enabled when `can_request_meeting()` says so (event open, group rules, blocks); otherwise it is disabled with an explanation. It links to `/requests?to=<id>` like the profile page (NET-06 builds that screen).

### Refresh
Pages are dynamic and read fresh on every request; tag and profile saves (`saveMyTags`, `saveProfile`, visibility) also call `revalidatePath("/recommendations", "layout")`, so the next load shows updated recommendations and saved list.

### Tests (stage 2)
- Unit: `src/lib/domain/recommendations.test.ts` (action schema, saved list, empty tags help).
- SQL: `supabase/tests/recommendation_actions.test.sql` (28 checks: skip/save/unsave round trip, privacy from attendees, organizers, platform admins and anon, writes refused for hidden, invited and other-event people, saved list drops blocked/hidden/removed/forbidden-group people, caller checks). The stage 1 expectation for attendee 01 changed because the seed saves attendee 04 for them.

## Stage 3: Test and security

### Security review of this module (what was checked, what changed)
| Area | Result |
|---|---|
| Authorization | Both server actions call `requireUser()` first; both pages build the list from `getActiveAttendance()` (the caller's own joined event, never an id from the URL); the database functions derive "me" from the session (`my_attendee_id`), so an id sent by the client can never act for someone else. A static test (`src/lib/attendee/recommendations-security.test.ts`) fails if an action stops checking the session, if client code touches recommendation data, or if the module reads the `attendees` table. |
| Validation | Every input is validated with zod on the server (`recommendationActionSchema`, `recommendationParamsSchema`, `restoreSkipped`'s event id). **Fixed:** the loader used `parse()`, whose `ZodError` repeats the rejected value in an error page; it now uses `safeParse()` and a fixed message (a test forbids `.parse(` in the module). |
| Same event | **Fixed:** skip/save used a bare insert, so a person in another event, a made-up id, a hidden, blocked or not-yet-joined attendee all failed with a generic RLS error. New RPC `set_recommendation_action(p_event, p_other, p_action)` (migration `*_set_recommendation_action.sql`) checks the target belongs to the event and is visible to the caller and otherwise raises **NW005**; the action shows one fixed message ("That person is not available to you in this event.") for all of them, so the answer never says which. Unsave only needs the person to be in the event, so a save of someone who has since hidden their profile can still be removed. The table's RLS stays as a second line of defence for direct writes. |
| Errors | Actions and loaders return fixed messages (`errorMessage()` or the one above); database text and ids are never shown (tests with hostile messages). |
| Privacy of reasons | A reason names only the tags both people share in a pairing kind (a shared interest, an offer that meets a seek); a person's other tags are never part of the page data. The functions return exactly the tag rows the caller can already read under RLS (a matches-only attendee's tags only reach someone they match, and disappear from the saved list once the match is gone). |
| Hardening | `restoreSkipped` also filters on the event id (an attendee id belongs to one event, so no behavior change; asserted by a test). |

### Archived tags
An archived tag (NET-03) can no longer be picked but stays on the profiles that have it. It **still counts** for a match (`scoreMatch()` and `_is_match` both work on tag ids) and is still named in the reason.

### Tests added
| Where | What |
|---|---|
| `src/lib/domain/matching-edge-cases.test.ts` | no overlap, all overlap, offer without seek (offer-offer, seek-seek, interest-only, empty other side), archived tags, reasons never mention tags outside the overlap (200 generated cases), 500 candidates ranked in well under a second, stable order |
| `src/app/(app)/recommendations/actions.test.ts` | session required, only event/person/action reach the database, bad inputs rejected before any query, NW005/NW003/RLS/database errors never leak |
| `src/lib/attendee/recommendations-security.test.ts` | static module guards, loader with hostile input, private tags never reach the page data, no-tags attendee, group rules checked twice |
| `supabase/tests/matchmaking_security.test.sql` (61 checks) | nobody but the owner reads/changes/detects `recommendation_actions` (attendees, the saved/skipped person, organizers of both orgs, platform admin); functions are SECURITY DEFINER with an empty search path and closed to `anon`; event boundary with a second event (lists, saved list, NW003/NW005); every unavailable target gives NW005; blocked, hidden and group-forbidden people never return (even with shared tags, both directions of a block); returned tags equal what RLS lets the caller read; archived tags still match; **500 generated attendees: `recommendation_candidates` and `saved_people` answer in under 2 seconds** (about 75 ms here) |
| `e2e/recommendations.spec.ts` | Playwright: a seed buyer sees a seller with "Offers Payments, which you look for", saves them, finds them in Saved with Request meeting, unsaves (needs the local stack, like the other e2e specs) |

Known limits (not bugs, no issue opened): the Saved page makes one `can_request_meeting` call per saved person (fine for the list sizes people actually save; a single RPC column would remove it), and "Request meeting" leads to the NET-06 placeholder until that stage lands.
