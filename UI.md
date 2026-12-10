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

Two screens keep their own title on purpose (the guard lists them): `/login`, a centred card outside the shell, and a conversation (`/messages/[id]`), whose header is the partner's avatar and a link to their profile.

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
  `bg-primary` / `text-primary-foreground`, `bg-brand` / `text-brand-foreground` (ThinkBIT green),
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

## 7. Checklist for a new page

1. `Page` + `PageHeader` (title, description, breadcrumbs if it is below a sidebar page, actions).
2. Sections with `Section`; lists with `Table` / `ItemList` / `CardGrid`; empty lists with `EmptyState`.
3. Forms with `Field`, `SubmitButton`, `FormMessage`; destructive actions behind `ConfirmDialog`.
4. `loading.tsx` with `PageSkeleton`, `error.tsx` with `RouteError`.
5. Words from `ACTIONS`; sentence case.
6. Colours from tokens only; look at it in dark mode, at 375 px and at 1440 px.
7. `npm run lint && npm run typecheck && npm test && npm run build`; for UI work also
   `npm run test:e2e -- e2e/ui-consistency.spec.ts` (see the README for `AXE_CORE_PATH`).
