import { expect, test, type Page } from "@playwright/test";

import { expectNoSeriousViolations } from "./support/axe";
import { signInWithEmailCode } from "./support/sign-in";

/**
 * NET-01-4 (Polish): axe on the events list, event form, import report and invite list; no sideways
 * scrolling or clipped buttons at 375 and 1440 px; the import flow with the keyboard only; dates and
 * times in the event's time zone; import errors that name the row.
 *
 * Needs the local stack with supabase/seed.sql (fake data only), like the other e2e specs.
 * organizer01@example.com owns the seed organization and event e0000000-...-000000000001.
 */
const EVENT = "e0000000-0000-4000-8000-000000000001";
const ORGANIZER = "organizer01@example.com";

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/** Buttons, links and fields that stick out of the viewport (clipped) at the current width. */
const clippedControls = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea")]
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && (box.right > document.documentElement.clientWidth + 1 || box.left < -1);
      })
      .map((el) => (el.getAttribute("aria-label") || el.textContent || el.id || el.tagName).trim().slice(0, 40)),
  );

const csvWithProblems = [
  "name,email,company,group",
  "Sample Polish One,polish1@example.com,Sample Co.,",
  "Sample Polish Two,polish2@example.com,,",
  "Sample No Email,,Sample Co.,",
  "Sample Bad Email,not-an-email,,",
].join("\n");

async function openReport(page: Page, eventId = EVENT) {
  await page.goto(`/organize/attendees?event=${eventId}`);
  await page.locator("#invite-file").setInputFiles({ name: "polish.csv", mimeType: "text/csv", buffer: Buffer.from(csvWithProblems) });
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(page.getByRole("heading", { name: "Validation report" })).toBeVisible();
}

test("axe: events list, event form, import report and invite list have no critical or serious issues", async ({ page }, info) => {
  await signInWithEmailCode(page, ORGANIZER);
  const pages: [string, string][] = [
    ["events list", "/organize/events"],
    ["new event form", "/organize/events/new"],
    ["event details and form", `/organize/events/${EVENT}`],
    ["organizers", "/organize/events/organizers"],
    ["invite list", `/organize/attendees?event=${EVENT}`],
    ["invite list, joined only", `/organize/attendees?event=${EVENT}&status=joined`],
    ["invite list, no match", `/organize/attendees?event=${EVENT}&q=zzzz-no-match`],
  ];
  for (const [name, url] of pages) {
    await page.goto(url);
    await page.getByRole("heading", { level: 1 }).waitFor();
    await expectNoSeriousViolations(page, name, info);
  }

  // Event form with errors (the error summary) and the import report (a state, not a URL).
  await page.goto("/organize/events/new");
  await page.getByRole("button", { name: "Create event" }).click();
  await expect(page.getByText("need fixing before this can be saved")).toBeVisible();
  await expectNoSeriousViolations(page, "event form with errors", info);

  await openReport(page);
  await expectNoSeriousViolations(page, "import report", info);
});

test("layout: event form, import report and invite list fit without sideways scrolling or clipped buttons", async ({ page }) => {
  await signInWithEmailCode(page, ORGANIZER);
  const targets: [string, () => Promise<void>][] = [
    ["event form", async () => void (await page.goto("/organize/events/new"))],
    ["event details", async () => void (await page.goto(`/organize/events/${EVENT}`))],
    ["invite list", async () => void (await page.goto(`/organize/attendees?event=${EVENT}`))],
    ["import report", () => openReport(page)],
  ];
  for (const [name, open] of targets) {
    await open();
    expect(await noSidewaysScroll(page), `${name}: page scrolls sideways`).toBe(true);
    expect(await clippedControls(page), `${name}: clipped controls`).toEqual([]);
  }
});

test("import by keyboard only: check the file, read the rows, add the invites, with focus always visible", async ({ page }, info) => {
  const run = `${Date.now().toString(36)}${info.project.name.replace(/\W/g, "")}`;
  await signInWithEmailCode(page, ORGANIZER);

  // A fresh event, so adding invites never touches the seed data.
  await page.goto("/organize/events/new");
  await page.getByLabel("Event name").fill(`Sample Polish ${run}`);
  await page.getByLabel("Start date").fill("2027-06-10");
  await page.getByLabel("End date").fill("2027-06-10");
  await page.getByRole("button", { name: "Create event" }).click();
  await expect(page).toHaveURL(/\/organize\/events\/[0-9a-f-]{36}/);
  const eventId = page.url().match(/events\/([0-9a-f-]{36})/)![1];

  const csv = [
    "name,email,company",
    `Sample Key One ${run},key1.${run}@example.com,Sample Co.`,
    `Sample Key Two ${run},key2.${run}@example.com,`,
    "Sample No Email,,Sample Co.",
  ].join("\n");
  await page.goto(`/organize/attendees?event=${eventId}`);
  await page.locator("#invite-file").setInputFiles({ name: "keys.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });

  const ring = () => page.evaluate(() => getComputedStyle(document.activeElement!).boxShadow !== "none" || getComputedStyle(document.activeElement!).outlineStyle !== "none");

  // File field -> Tab -> "Check file" -> Enter.
  await page.locator("#invite-file").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Check file" })).toBeFocused();
  expect(await ring()).toBe(true);
  await page.keyboard.press("Enter");

  // Focus moves to the report, not to the page body; the problem names the row in plain words.
  await expect(page.getByRole("heading", { name: "Validation report" })).toBeFocused();
  await expect(page.getByText("Row 4: email is missing")).toBeVisible();

  // Tab to "Add 2 invites" and press Enter.
  const add = page.getByRole("button", { name: "Add 2 invites" });
  for (let i = 0; i < 10 && !(await add.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(add).toBeFocused();
  expect(await ring()).toBe(true);
  await page.keyboard.press("Enter");

  // The result gets focus, and the new invites are in the list.
  await expect(page.getByRole("status").filter({ hasText: /Added 2 attendees/ })).toBeFocused();
  await expect(page.getByRole("row").filter({ hasText: `key1.${run}@example.com` })).toHaveCount(1);
});

test("dates and times show in the event's time zone", async ({ page }) => {
  await signInWithEmailCode(page, ORGANIZER);

  // Day first, e.g. "10 – 11 Dec 2026".
  await page.goto("/organize/events");
  await expect(page.getByRole("main")).toContainText(/\d{1,2}( – \d{1,2})? [A-Z][a-z]{2} \d{4}/);

  // The event page says when it was created, with the time and the zone, e.g. "10 Dec 2026, 9:00 AM (Asia/Manila time)".
  await page.goto(`/organize/events/${EVENT}`);
  await expect(page.getByText(/Created \d{1,2} [A-Z][a-z]{2} \d{4}, \d{1,2}:\d{2} (AM|PM) \(.+ time\)/)).toBeVisible();
});

test("the join code, copy buttons and confirm dialogs work with the keyboard", async ({ page }) => {
  await signInWithEmailCode(page, ORGANIZER);
  await page.goto(`/organize/attendees?event=${EVENT}`);

  // Each copy button names what it copies in its visible text.
  await expect(page.getByRole("button", { name: "Copy code" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible();

  // Regenerate asks first; Escape cancels and puts focus back on the button; nothing changes.
  const before = (await page.locator("p.font-mono").first().innerText()).trim();
  const regenerate = page.getByRole("button", { name: "Regenerate code" });
  await regenerate.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Make a new join code?" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(regenerate).toBeFocused();
  expect((await page.locator("p.font-mono").first().innerText()).trim()).toBe(before);
});
