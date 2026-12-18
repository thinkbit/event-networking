# UI guide

How every screen of Event Networking is built, so the app looks and behaves like one product. Use the
component named in each table; do not rebuild it on the page. If a pattern is missing, add it to the
shared component (and to this file) instead of styling one screen.

The rules are checked by `src/lib/ui-guard.test.ts` (colours, wording, hand-built markup) and by
`e2e/ui-consistency.spec.ts` (every page, light and dark, 375 px and 1440 px, axe).

## 1. Page layout

Every page is `Page` + `PageHeader`, then its sections.

```tsx
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";

export default async function Page() {
  return (
    <Page>
      <PageHeader
        title="Meetings"                                  // the only <h1>, sentence case
        description="Every meeting of Sample Business Expo 2026."
        breadcrumbs={[{ label: "Events", href: "/organize/events" }, { label: "Settings" }]}
        actions={<><EventPicker … /><Button>Export CSV</Button></>}
      />
      <Section title="Filters">…</Section>
    </Page>
  );
}
```

| Part | Rule | Component |
| --- | --- | --- |
| Title | One `<h1>` per page, sentence case, from `PageHeader`. Never write an `<h1>` in a page (the guard fails). | `PageHeader title` |
| Description | One or two sentences: what the page is for, or which event it shows. | `PageHeader description` |
| Breadcrumbs | Only on pages **below** a sidebar item (`Events › Settings`). Parents are links, the last item is the current page. Sidebar pages have none. | `PageHeader breadcrumbs` / `Breadcrumbs` |
| Primary action | Top right (under the title on a phone). It is the **last** item in `actions` and the only default-variant button; the others are `variant="outline"`. An event picker goes first. | `PageHeader actions` |
| Width | `full` (lists, dashboards), `narrow` (reading column), `form` (one form), `card` (one small card). | `Page width` |
| Sections | A titled block of a page (card, or `variant="plain"`). `h2` in a page, `h3` inside a section. | `Section` |
| Placeholder | A page whose module is not built yet. Replace it when you build the page. | `PlaceholderPage` |
| Full-screen message | 403, 404, sign-in problems: outside the app shell. | `FullPageMessage` |

`/login` is the one page with its own title: a centred card outside the shell.

## 2. Lists

| Need | Component | Notes |
| --- | --- | --- |
| Records with several columns (attendees, meetings, figures) | `Table` (`@/components/ui/table`) | Bordered card, scrolls sideways **inside** the card on a phone (the page never does), hidden caption from `label`. Use `TableHeader/Body/Row/Head/Cell`; right-align numbers with `className="text-right"`. Never write `<table>`. |
| A stack of rows with actions (locations, organizers) | `ItemList` + `ItemRow` | Text left (truncates), actions right (below on a phone). |
| Cards (events, people) | `CardGrid` | One column on a phone, two on a wide screen. |
| "All / Open / Closed" switcher (status, day, organization) | `FilterNav` | Server-rendered links, current one filled, `aria-current="page"`. |
| Several filters (select + search) | a GET `<form>` with `Field` + `NativeSelect`, `Apply filters` and `Clear filters` | Plain GET: works without JavaScript and the URL is shareable. |
| Paging | `Pagination` (`MeetingsPagination` adds the "Showing x–y of N" line) | Previous / Next with "Page 2 of 5". |
| Event picker (organizer and attendee pages) | `EventPicker` | Path action = GET (`event` field); server action = POST (`eventId`). Button: "Switch event". |
| A native select | `NativeSelect` | Same look as `Input`. A raw `<select>` fails the guard. |

## 3. Forms

```tsx
<form action={formAction} className="space-y-4">
  <Field id="name" label="Event name" error={state.fieldErrors?.name} hint="Shown to attendees.">
    <Input name="name" defaultValue={…} />
  </Field>
  <Field id="venue" label="Venue" optional><Input name="venue" /></Field>
  <FormActions>
    <SubmitButton pending={pending} pendingLabel="Saving…">Save changes</SubmitButton>
    <Button type="button" variant="outline">Cancel</Button>
    <FormMessage error={state.error} success={state.message} />
  </FormActions>
</form>
```

| Part | Rule | Component |
| --- | --- | --- |
| Label, control, hint, error | `Field` wires `for`/`id`, `aria-describedby` and `aria-invalid`. Every input has a visible label (`hideLabel` keeps it for screen readers only). The error is a `role="alert"` paragraph under the control. | `Field` |
| Required / optional | Fields are required unless they say so: mark the exception with `optional` ("Venue (optional)"). Do not add "(required)" or asterisks. | `Field optional` |
| Answer of a form | One always-present live region next to the submit button: red text for an error, green for success. | `FormMessage` |
| Submit | Full width on a phone, spinner and "…ing" label while it works. | `SubmitButton` |
| Button row | Submit first, then Cancel. | `FormActions` |
| Notices inside a page | Info, success, warning, error banners. Error is `role="alert"`, others `role="status"`. | `Notice` |

**Where feedback goes.** A form that has its own submit button reports inline (`FormMessage`).
An action on a row or a toggle (activate a location, copy a link, delete a window) reports with a
toast (`toast.success` / `toast.error` from `sonner`). Do both only for errors the user must fix.

## 4. Empty, loading and error states

| State | Component | Rule |
| --- | --- | --- |
| Nothing to show yet | `EmptyState` | Icon, title, one sentence on what to do, and the action button when there is one ("Add window"). Never leave a bare "No results" line. |
| Part of a page failed to load | `ErrorBlock` | "Could not load the meetings" + what to try. The rest of the page still works. |
| Whole page failed | `error.tsx` rendering `RouteError` | Thin wrapper that only sets the wording. Logs the error to the console, shows fixed text, "Try again" button. Never print `error.message`. |
| Loading | `loading.tsx` rendering `PageSkeleton` (`variant`: default, cards, form, table, sidebar) | Same header/body shape as the loaded page, so nothing jumps. |
| 403 / 404 | `FullPageMessage` | "Back to My events" button. |
| Destructive or irreversible action | `ConfirmDialog` | Title is the question ("Delete Table 6?"), description says what happens and whether it can be undone, the confirm button is named after the action. No `window.confirm`, no inline "Confirm / Keep" buttons. |

## 5. Buttons and wording

The shared words live in `src/config/copy.ts` (`ACTIONS`). Sentence case everywhere: "Save changes",
"Add window", "Switch event", never "Save Changes". Proper names keep their capitals ("My events").

| Action | Label | Variant |
| --- | --- | --- |
| Save a form | **Save changes**; when a page has several forms, **Save &lt;thing&gt;** ("Save profile", "Save tags") | default |
| Leave without doing anything | **Cancel** | outline |
| Destroy a record for good | **Delete** (confirm with `ConfirmDialog`) | destructive in the dialog, ghost on the row |
| Take something out of a list or off a person | **Remove** | ghost/outline, destructive in the dialog |
| Create | **Create &lt;thing&gt;** or **Add &lt;thing&gt;** (Add = put into an existing list) | default |
| Edit / rename | **Edit**, **Rename** | outline |
| Run a search | **Search** | default |
| Filters | **Apply filters** / **Clear filters** | default / ghost or outline |
| Failed to load | **Try again** | default |
| Go back | **Back to My events** | outline |
| Pending | the action in the "-ing" form with an ellipsis: **Saving…**, **Deleting…** | – |

Do not use the synonyms in `DISCOURAGED_LABELS` (Submit, Discard, Keep, Retry, Reload, OK, Trash,
Erase, Clear, Reset, "Go home", "Back to dashboard", "Confirm delete"); the guard test fails on them.
Icon-only buttons need an `aria-label`. If a button shows text, its `aria-label` must contain that text
(axe: "label in name").

Page copy: sentence case titles, no trailing period on titles, buttons and labels, full sentences with
a period in descriptions and messages. Dates and times use the event time zone (`formatLocalTime`).

## 6. Colours and dark mode

- **Only theme tokens.** Colours are defined once, in `src/app/globals.css`, as CSS variables with a light
  (`:root`) and a dark (`.dark`) value, and exposed by `@theme inline`. Components use the Tailwind
  token classes: `bg-background`, `text-foreground`, `bg-card`, `text-muted-foreground`, `border`,
  `bg-primary` / `text-primary-foreground`, `bg-brand` / `text-brand-foreground` (ThinkBIT Labs blue),
  `bg-accent`, `text-destructive` / `bg-destructive`, `text-success`, `text-warning`, `bg-overlay`.
- **Never** write a hex, `rgb()`, `hsl()`, `oklch()`, a palette class (`bg-red-500`), `text-white`,
  `bg-black` or an inline colour style outside `globals.css`. `ui-guard.test.ts` fails the build on all of them.
  A new colour = a new token with both a light and a dark value (the guard checks the pairs).
- **Dark mode.** `ThemeToggle` (header) offers Light, Dark and System; the choice is saved in
  `localStorage` (`nw-theme`) and applied before the first paint by `THEME_INIT_SCRIPT` (no flash). Tokens
  switch with the `.dark` class on `<html>`; there is no `dark:` colour override in components except
  where a token alone cannot do it (`dark:bg-input/30` on inputs). Check every new screen in both modes.
- **Contrast.** Text on `bg-brand` uses `text-brand-foreground`; text on tinted surfaces uses `text-foreground`
  or `text-muted-foreground`. axe checks contrast on every page in both modes (`e2e/ui-consistency.spec.ts`).

## Brand

Event Networking is a ThinkBIT Labs product. One lead colour (blue) with two helper accents, each
with one job, so screens feel friendly without getting loud.

- **Typeface.** Titillium Web (ThinkBIT's own), self-hosted from `@fontsource/titillium-web`
  (OFL-1.1; weights 400, 600, 700 imported in `src/app/layout.tsx`). Headings are bold (700) in ink
  (`text-foreground`, a soft navy), never pure black.
- **Colours** (tokens in `globals.css`, light and dark):

  | Role | Token / class | Light | Use |
  |---|---|---|---|
  | Lead | `brand` | #2457D6 | Mark, stripe, active nav, focus ring, chart highlight |
  | Action | `primary` (`brand-strong`) | #1F4FC4 | Buttons and links; white text 7:1 |
  | Green accent | `accent-green` / `-tint` / `-ink` | #11A37F | Money, success, accepted, held |
  | Violet accent | `accent-violet` / `-tint` / `-ink` | #8B5CF6 | People, groups, sponsors, events |
  | Neutral | `neutral-tint` / `neutral-ink` | #EEF0F2 | Closed, cancelled, "other" |
  | Danger | `danger-tint` / `danger-ink` | #FDECEC | No-show, errors |
  | Ink | `foreground` | #1C2330 | Text |

  Accents appear only as light tints, thin lines and small icons, never as large blocks. Text in an
  accent always uses its `-ink` step on its `-tint` (4.5:1 or better in both themes). No orange.
- **Signature stripe.** `brand-stripe` (a utility in `globals.css`): blue 0–62 %, green 62–81 %,
  violet 81–100 %, hard stops, 5 px tall on top of the app header and the sign-in panel.
- **Product mark.** `ProductMark` (`src/components/brand/brand.tsx`): a blue tile with the Labs
  dots (white, light green, light violet) and two linked people. `Wordmark` = mark + "Event
  Networking" + "by ThinkBIT Labs". The favicon (`src/app/icon.svg`) is the same mark.
- **Shell.** White header and white sidebar with a border. The active nav item is a blue tint with
  blue text and a 3 px blue bar on its left. The sign-in, 403 and 404 screens use `BrandSplit`: a
  blue panel with the stripe, the wordmark, the tagline and an illustration.
- **People.** `PersonAvatar` shows the person's photo, or else an `IllustratedAvatar`: a drawn
  person picked from their attendee id in the event (the header uses the same id), so a person
  looks the same on every screen. Drawings are decorative;
  where the old initials carried a name ("No photo yet for …") the fallback keeps it. Attendee
  groups get an icon and tone from their name (`groupStyle`: buyer blue, seller green, sponsor and
  speaker violet, others neutral), shown as a `GroupBadge` and as a small badge on the avatar.
- **Companies.** `CompanyBadge` / `CompanyLogo`: a small tinted tile with an icon chosen from the
  company name (bank → card, school → cap…). It is not the company's real logo, so it is
  decorative; the name beside it is the information.
- **Icons.** `IconChip` (tones `blue`, `green`, `violet`, `neutral`, `danger`) heads figure cards,
  chart titles and agenda days. Badges have the same five tones as variants.
- **Statuses.** Accepted, held, joined: green + check. Pending, scheduled, invited: blue + clock or
  mail. Declined, cancelled, expired: neutral. No-show: danger. The word is always shown.
- **Charts.** Neutral grey (`chart-4`) for the baseline, blue for the highlight; categorical order
  blue, violet, green.

## 7. Checklist for a new page

1. `Page` + `PageHeader` (title, description, breadcrumbs if it is below a sidebar page, actions).
2. Sections with `Section`; lists with `Table` / `ItemList` / `CardGrid`; empty lists with `EmptyState`.
3. Forms with `Field`, `SubmitButton`, `FormMessage`; destructive actions behind `ConfirmDialog`.
4. `loading.tsx` with `PageSkeleton`, `error.tsx` with `RouteError`.
5. Words from `ACTIONS`; sentence case.
6. Colours from tokens only; look at it in dark mode, at 375 px and at 1440 px.
7. `npm run lint && npm run typecheck && npm test && npm run build`; for UI work also
   `npm run test:e2e -- e2e/ui-consistency.spec.ts` (see the README for `AXE_CORE_PATH`).
