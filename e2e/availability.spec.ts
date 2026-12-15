import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { signIn } from "./helpers";
import { runSql } from "./support/db";

/**
 * NET-05-3: an attendee blocks a time slot on /availability and sees it as Blocked in the day view
 * (also after a reload), then makes it available again so the test can run again.
 *
 * Needs the local stack with supabase/seed.sql (fake data only): "Sample Attendee 10" has joined the
 * seed event and has no meetings or blocks. The seed's meeting times are fixed dates (10 and 11 Dec
 * 2026) and a slot that has started cannot be changed, so before the test the seed event is moved
 * to start tomorrow when its dates are over (e2e/support/shift-seed-dates.sql, the same step the
 * journeys run; it uses `psql` in the local database container, see e2e/support/db.ts). Set
 * E2E_SKIP_SEED_SHIFT=1 to skip it.
 */
const ATTENDEE_EMAIL = "attendee10@example.ph";

test.beforeAll(() => {
  if (process.env.E2E_SKIP_SEED_SHIFT === "1") return;
  runSql(readFileSync(join(__dirname, "support", "shift-seed-dates.sql"), "utf8"));
});

/** The day view: one list item per time slot. */
const dayView = (page: Page) => page.getByRole("list", { name: /^Your time slots on / });

/** The slot row that shows `time` (for example "9:15–9:30 AM"). */
const slotRow = (page: Page, time: string): Locator =>
  dayView(page).getByRole("listitem").filter({ has: page.getByText(time, { exact: true }) });

test("an attendee blocks a time slot and sees it as blocked in the day view", async ({ page }) => {
  await signIn(page, ATTENDEE_EMAIL);
  await page.goto("/availability");
  await expect(page.getByRole("heading", { name: "Availability", level: 1 })).toBeVisible();
  await expect(dayView(page)).toBeVisible();

  // The first slot that can still be blocked.
  const openRow = dayView(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: /^Block / }) })
    .first();
  await expect(openRow, "no open slot left: run `npm run db:reset`, or let the seed shift run").toBeVisible();
  await expect(openRow).toHaveAttribute("data-state", "open");
  await expect(openRow.getByText("Open", { exact: true })).toBeVisible();
  const time = ((await openRow.locator("p").first().textContent()) ?? "").trim();
  expect(time).toMatch(/^\d{1,2}:\d{2}(?: [AP]M)?–\d{1,2}:\d{2} [AP]M$/);

  const row = slotRow(page, time);
  const summary = page.getByText(/\d+ open · \d+ blocked · \d+ meetings?/);
  const blockedBefore = Number(/(\d+) blocked/.exec((await summary.textContent()) ?? "")?.[1] ?? "0");

  // Block it.
  await row.getByRole("button", { name: /^Block .*: I cannot meet then$/ }).click();
  await expect(row).toHaveAttribute("data-state", "blocked");
  await expect(row.getByText("Blocked", { exact: true })).toBeVisible();
  await expect(row.getByRole("button", { name: /^Make .* available again$/ })).toBeVisible();
  await expect(row.getByRole("button", { name: /^Block / })).toHaveCount(0);
  await expect(summary).toContainText(`${blockedBefore + 1} blocked`);

  // It is stored, not only shown: still blocked after a reload.
  await page.reload();
  await expect(slotRow(page, time)).toHaveAttribute("data-state", "blocked");
  await expect(slotRow(page, time).getByText("Blocked", { exact: true })).toBeVisible();

  // Make it available again, so the next run starts from the same state.
  await slotRow(page, time).getByRole("button", { name: /^Make .* available again$/ }).click();
  await expect(slotRow(page, time)).toHaveAttribute("data-state", "open");
  await expect(slotRow(page, time).getByText("Open", { exact: true })).toBeVisible();
  await expect(summary).toContainText(`${blockedBefore} blocked`);
});
