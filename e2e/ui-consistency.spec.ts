import { expect, test, type Page } from "@playwright/test";

import { expectNoSeriousViolations } from "./support/axe";
import { signInWithEmailCode } from "./support/sign-in";

/**
 * NET-UI: every page of the app, light and dark, at 375 px and 1440 px (the two Playwright
 * projects). For each page: it loads, it has one page title (h1) from the shared PageHeader, it does
 * not scroll sideways, and axe finds no serious or critical issue. Dark mode is switched through the
 * same localStorage key the theme toggle writes, before the page loads (so the no-flash script is
 * what applies it).
 *
 * Needs the local stack (npm run db:start) and, like the other a11y specs, AXE_CORE_PATH or the
 * axe-core copy that eslint-plugin-jsx-a11y installs. Fake seed accounts only.
 */
const EVENT = "e0000000-0000-4000-8000-000000000001";

const PUBLIC: [string, string][] = [
  ["login", "/login"],
  ["not found", "/this-page-does-not-exist"],
];

const ATTENDEE: [string, string][] = [
  ["my events", "/"],
  ["join", "/join/EXPO2026"],
  ["my profile", "/profile"],
  ["blocked people", "/profile/blocked"],
  ["people", "/directory"],
  ["people, no results", "/directory?q=zzzzzz"],
  ["recommended", "/recommendations"],
  ["saved recommendations", "/recommendations/saved"],
  ["meeting requests", "/requests"],
  ["agenda", "/agenda"],
  ["availability", "/availability"],
  ["contacts", "/contacts"],
  ["messages", "/messages"],
];

/** The same screens before the person has joined: the empty states ("Join an event …"). */
const NOT_JOINED: [string, string][] = [
  ["my events", "/"],
  ["my profile", "/profile"],
  ["people", "/directory"],
  ["recommended", "/recommendations"],
];

const ORGANIZER: [string, string][] = [
  ["dashboard", `/organize?event=${EVENT}`],
  ["events", "/organize/events"],
  ["new event", "/organize/events/new"],
  ["event settings", `/organize/events/${EVENT}`],
  ["organizers", `/organize/events/organizers?event=${EVENT}`],
  ["attendees", `/organize/attendees?event=${EVENT}`],
  ["interests", `/organize/interests?event=${EVENT}`],
  ["schedule", `/organize/schedule?event=${EVENT}`],
  ["meetings", `/organize/meetings?event=${EVENT}`],
  ["reports", `/organize/reports?event=${EVENT}`],
  ["matchmaking", "/organize/matchmaking"],
  ["matchmaking preview", `/organize/matchmaking/preview?event=${EVENT}`],
  ["sponsor leads", `/organize/leads?event=${EVENT}`],
  ["sponsor lead report", `/organize/leads/c0000000-0000-4000-8000-000000000005?event=${EVENT}`],
];

/** A sponsor's own lead list (Sample Attendee 05 is in the Sponsor group). */
const SPONSOR: [string, string][] = [["my leads", "/leads"]];

const ADMIN: [string, string][] = [["admin", "/admin"]];

async function useTheme(page: Page, theme: "light" | "dark") {
  await page.addInitScript((value) => window.localStorage.setItem("nw-theme", value), theme);
}

async function checkPages(page: Page, pages: [string, string][], theme: "light" | "dark", info: Parameters<typeof expectNoSeriousViolations>[2]) {
  for (const [name, url] of pages) {
    const label = `${name} (${theme}, ${info.project.name})`;
    const response = await page.goto(url);
    expect(response, label).not.toBeNull();
    await page.waitForLoadState("networkidle");
    // The page itself, not its loading skeleton.
    await expect(page.getByRole("heading", { level: 1 }), `${label}: exactly one page title`).toHaveCount(1);
    await expect(page.locator("html"), `${label}: theme class`).toHaveClass(theme === "dark" ? /\bdark\b/ : /^((?!\bdark\b).)*$/);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
      `${label}: no sideways scroll`,
    ).toBe(true);
    await expectNoSeriousViolations(page, label, info);
  }
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} mode`, () => {
    test.beforeEach(async ({ page }) => useTheme(page, theme));

    test("public pages", async ({ page }, info) => {
      await checkPages(page, PUBLIC, theme, info);
    });

    test("attendee pages (joined)", async ({ page }, info) => {
      await signInWithEmailCode(page, "attendee01@example.ph");
      await checkPages(page, ATTENDEE, theme, info);

      // A person's page needs a real id: open the first one from the directory.
      await page.goto("/directory");
      await page.getByRole("link", { name: /Sample / }).first().click();
      await page.waitForURL(/\/directory\/[0-9a-f-]{36}/);
      await checkPages(page, [["person", new URL(page.url()).pathname]], theme, info);

      // Sample Attendee 01 has two accepted meetings in the seed: a conversation with one partner and a
      // reschedule page for one meeting.
      await checkPages(page, [["conversation", "/messages/c0000000-0000-4000-8000-000000000002"]], theme, info);
      await page.goto("/agenda");
      await page.getByRole("link", { name: /Propose a new time for the meeting/ }).first().click();
      await page.waitForURL(/\/agenda\/[0-9a-f-]{36}\/reschedule/);
      await checkPages(page, [["reschedule", new URL(page.url()).pathname]], theme, info);
    });

    test("attendee pages (invited, not joined yet)", async ({ page }, info) => {
      await signInWithEmailCode(page, "attendee12@example.ph");
      await checkPages(page, NOT_JOINED, theme, info);
    });

    test("sponsor attendee pages", async ({ page }, info) => {
      await signInWithEmailCode(page, "attendee05@example.ph");
      await checkPages(page, SPONSOR, theme, info);
    });

    test("organizer pages", async ({ page }, info) => {
      await signInWithEmailCode(page, "organizer01@example.com");
      await checkPages(page, ORGANIZER, theme, info);
    });

    test("platform admin pages", async ({ page }, info) => {
      await signInWithEmailCode(page, "platform.admin@example.com");
      await checkPages(page, ADMIN, theme, info);
    });
  });
}

test("the theme toggle switches and remembers the choice", async ({ page }) => {
  await signInWithEmailCode(page, "attendee01@example.ph");
  await page.goto("/");
  await page.getByRole("button", { name: "Change color theme" }).click();
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.getByRole("button", { name: "Change color theme" }).click();
  await page.getByRole("menuitemradio", { name: "Light" }).click();
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
});
