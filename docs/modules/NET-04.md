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
Save and skip (stage 2), organizer weights and pinned recommendations (stage 5; `/organize/matchmaking` was a placeholder until then).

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

## Stage 4: Polish

A UX and accessibility pass over `/recommendations` and `/recommendations/saved` at 375 px and 1440 px. The user-facing description (score, reasons, skip, save, Saved list) is in the README section "Matchmaking (NET-04)".

### What changed
| Area | Change |
|---|---|
| One card for both pages | `src/components/recommendations/recommendation-card.tsx` renders a person with `ReasonList` and the buttons for the page (`mode="recommended"`: Save, Skip; `mode="saved"`: Request meeting, Unsave). The two pages no longer carry their own copies of the card markup. |
| Touch targets | `TOUCH_TARGET = "h-11 sm:h-9"` (`styles.ts`): 44 px tall on a phone for Save, Skip, Unsave, Request meeting (link and disabled), Show skipped again, the Saved link and the empty-state buttons; the normal 36 px from the `sm` breakpoint. |
| Stacking | Lists use `grid gap-3 sm:grid-cols-2`: one column at 375 px, two at 1440 px. Checked for horizontal scrolling. |
| Undo skip | Skip shows a toast "Skipped <name>" with an **Undo** button for 5 seconds (`UNDO_SKIP_MS`). Undo calls the same server action with `unskip` and confirms with "<name> is back in your recommendations." |
| Loading | `recommendations/loading.tsx` renders `RecommendationsSkeleton`: title placeholders and four card-shaped placeholders (same height as a real card including the 44 px button row, so the page does not jump). It is one `role="status"` region with `aria-busy` and the label "Loading recommendations"; the placeholder cards are `aria-hidden`. Used by both pages. |
| Keyboard | After a card leaves the list (save, skip, unsave) focus moves to the profile link of the next card, else the previous one, else the page title (`#matchmaking-title`, `tabIndex={-1}`), instead of dropping to the page body. |
| Wording and labels | Messages are plain sentences ("Saved. Find them in your saved list.", "Skipped.", "Removed from your saved list.", "Skip undone. They are back in your recommendations."). Every button has an `aria-label` naming the person. The disabled Request meeting button used a `title` tooltip (not available on touch or to many screen readers): it now has `aria-describedby` pointing to visible text under the button. |

### Database: `unskipped`
Migration `20261210151640_unskip_recommendation.sql` replaces `networking.set_recommendation_action()` (same signature) so that it accepts a fourth action, **`unskipped`**: it deletes only the caller's **skip** of that person. `unsaved` deletes only the caller's save. Both need only that the person is in the event (NW005 otherwise), so they still work after the person hid their profile. Other errors are unchanged: NW003 (not a joined attendee, or the person is the caller), 22023 (unknown action). No new tables, so no new RLS. The app maps `save | skip | unsave | unskip` to `saved | skipped | unsaved | unskipped` with `rpcAction()` (`src/lib/domain/recommendations.ts`); `src/lib/supabase/types.ts` has the new value.

### Accessibility check
- **axe-core** on each page: critical and serious issues fail `e2e/recommendations-polish.spec.ts` (Recommended, Saved, no-tags empty state and Saved empty state; both viewports; the spec injects axe from `AXE_CORE_PATH` or the copy that `eslint-plugin-jsx-a11y` installs, so it is not a dependency).
- Colors use the shadcn tokens (`text-muted-foreground`, `bg-primary`), no hardcoded colors; focus rings come from the shared `Button` and `PersonCard` (`focus-within:ring`).

### Tests added
| Where | What |
|---|---|
| `src/components/recommendations/recommendation-card.test.tsx` | 44 px classes on Save, Skip, Unsave and Request meeting; names on every button; the disabled Request meeting points to visible text and has no `title`; skeleton is a labelled busy region with four hidden cards |
| `src/app/(app)/recommendations/actions.test.ts`, `src/lib/domain/recommendations.test.ts` | `unskip` accepted and mapped to `unskipped`; the success message of each action; `rpcAction` |
| `supabase/tests/recommendation_undo.test.sql` (19 checks) | skip then undo brings the person back; `unskipped` leaves a save, `unsaved` leaves a skip; another attendee's skip is never touched; undo works for a person who is now hidden; NW005, NW003, 22023, anon denied; privileges and `search_path` unchanged |
| `e2e/recommendations-polish.spec.ts` | axe on every page and viewport; 375 px: single column, no sideways scroll, buttons at least 44 px; Skip then Undo; Undo disappears after about 5 seconds; keyboard focus after Save; skeleton while loading |

## Stage 5: Stretch (organizer controls)

**Screens:** `/organize/matchmaking` (weights and pins) and `/organize/matchmaking/preview` (one attendee's recommendations). Both are for organizers (`requireOrganizer()`); the settings page shows its controls only to **owners and admins**, the preview works for **any organizer role**.

### Weights
- Table `networking.matchmaking_settings` (migration `20261210174041_matchmaking_controls.sql`): one optional row per event, `weight_shared_interest` (default 2), `weight_offer_meets_seek` (4), `weight_group_pair` (1), each `smallint` with `check (between 0 and 5)`, plus `updated_at` and `updated_by` stamped by a trigger (never taken from the client). **No row = the defaults.**
- One weight step is `POINTS_PER_WEIGHT = 5` points (`src/lib/domain/matchmaking-settings.ts`): the defaults give 10 / 20 / 5, the numbers of stage 1, so nothing changes for an event that never sets weights. `weightsToPoints()` turns the 0-5 values into the `MatchWeights` that `scoreMatch()` already accepted.
- Used everywhere a person is ranked: Recommended for you, the Saved list and the preview. `loadContext()` (`src/lib/attendee/recommendations.ts`) reads the row under RLS (attendees of the event may read it) and every ranking passes the weights on.
- **Weight 0 switches a factor off.** `scoreMatch()` now adds the group-pair bonus only when something that still counts matched (`score > 0`) and the group-pair weight is above 0, so a pair that only matched through a factor set to 0 scores 0 and is not recommended. With the default weights `score > 0` is the same as "has a reason", so nothing changes for them. `networking._is_match` (used for "visible to matches") does not know about weights: the database may offer a candidate that the app then ranks 0 and drops, never the other way round.
- Validation (`matchmakingWeightsInput`): a number or plain digits, whole, 0 to 5. `z.coerce` would turn `null`, `""` and `[]` into 0 (a factor silently switched off), so the schema only coerces numeric text.
- Owners and admins write (insert/update/delete policies check `has_org_role(<event's org>, ['owner','admin'])`); staff, attendees, other organizations and platform admins cannot, and anon has no access.

### Pins ("Featured")
- Table `networking.matchmaking_pins`: `(event_id, attendee_id, to_group_id)` unique, composite foreign keys to `attendees (event_id, id)` and `attendee_groups (event_id, id)` (a person or group of another event is refused, `23503`), deleted with the person or the group. Insert and delete for owners and admins; **no update** (add or remove). Organizers and platform admins read; **attendees cannot read the table**, they only get the result from `featured_people()`.
- `networking.featured_people(p_event)` (attendees): the people pinned to the caller's group who are joined, not the caller, not `hidden`, not blocked either way, visible to the caller (`_attendee_visible_to`), in a group pair that may meet in at least one direction, and not already saved or skipped by the caller. They do **not** need to match. Errors: NW003 for a caller who has not joined the event.
- `buildRecommendationsWithFeatured()` puts them first (best score, then name) with `featured: true`, de-duplicates them against the ranked matches and keeps the total at the top 20. The card shows a **Featured** badge (text plus a star icon) and, when there is no reason, "Suggested by the event organizers."

### Preview
- `networking.preview_recommendation_candidates(p_event, p_attendee)` and `networking.preview_featured_people(p_event, p_attendee)`: **any organizer of the event** (`can_manage_event`), else NW003; the attendee must be a joined attendee of the event, else NW005.
- Both call the same internal functions as the attendee's own lists (`_recommendation_candidates_for` and `_featured_people_for`, not executable by clients) with `personal = false`: **blocks, saves and skips are not applied**. They are private to the attendee (a block must stay invisible to the blocked person, and organizers cannot read `recommendation_actions`), and leaving them out is the only way a preview cannot reveal them by omission. Hidden attendees are still never recommended.
- `recommendation_candidates()` keeps its signature and rows; it is now a thin wrapper over the internal function with `personal = true`.
- The page lists up to 20 attendees matching a name search (`attendee_directory`, never `attendees`: no email or badge code), then shows the ranked list with rank, score, reasons and Featured. Photos are not loaded in the preview.

### Tests added
| Where | What |
|---|---|
| `src/lib/domain/matchmaking-settings.test.ts` | defaults equal the stage 1 points; weights to points; damaged rows fall back to defaults; 0-5 whole numbers (edges, text, `null`, `""`, NaN, fractions); pin, unpin and preview inputs |
| `src/lib/domain/recommendations-featured.test.ts` | **weighting:** a higher weight reorders, weight 0 drops a factor (and the group bonus never rescues it), group weight 0 removes the bonus and its reason, Saved list uses the weights. **Pinning:** featured first, flagged, shown without a match, listed once, ordered, within the top 20 and a smaller limit, nobody pinned = unchanged |
| `src/lib/attendee/recommendations-featured.test.ts` | the attendee loader reads the event's weights and the pins (and never sends an attendee id) |
| `src/lib/organizer/matchmaking.test.ts` | the preview loader (preview functions with the attendee id, weights, pins first, bad ids, fixed errors), owner/admin vs staff, directory reads without email, LIKE escaping |
| `src/app/(app)/organize/matchmaking/actions.test.ts` | session first, bad input never queries, staff answered "only owners and admins", duplicate and foreign-key pins, unpin deleting nothing, no database text |
| `src/app/(app)/organize/matchmaking/pages.test.tsx` | owner sees the controls; staff sees values and pins but no controls and still has the preview; preview for any organizer; empty and error states; no echo of the search term |
| `src/components/matchmaking/matchmaking.test.tsx` | Featured label, labelled fields with hints, staff markup |
| `supabase/tests/matchmaking_controls.test.sql` (72 checks) | RLS of both tables for owner, admin, staff, attendee, other organization, platform admin and anon; limits (0-5, no update of a pin, foreign keys); `featured_people()` (group, joined, hidden, blocked, saved, group rules, tag ids); preview functions (staff yes, attendee/other org/platform admin NW003, NW005, ignores blocks, saves and skips); the refactored `recommendation_candidates()` is unchanged; privileges and `search_path` |
| `e2e/matchmaking-controls.spec.ts` | Playwright at 375 px and 1440 px: weights saved and refused, pin and remove, preview with Featured, the attendee sees Featured, staff cannot edit, attendees are turned away, axe on both screens, keyboard order (needs the local stack) |

### Known limits
- The "Person to feature" list shows the first 500 attendees by name (the page says when it is cut); a name search for pins would remove the limit.
- Pins and weights are not written to the audit log.


### UI conventions
The screens follow `UI.md` (merged from NET-UI while this stage was open): `Page` / `PageHeader` (the preview has the breadcrumb Matchmaking › Preview recommendations), `Section`, `Field`, `NativeSelect`, `SubmitButton` / `FormMessage` (weights and pin forms answer inline; removing a pin answers with a toast), `ItemList`, `ErrorBlock`, `RouteError` and `PageSkeleton`. Action words come from `ACTIONS` ("Remove", "Search"); "Restore defaults" puts 2 / 4 / 1 back. The preview page is also in `e2e/ui-consistency.spec.ts`.
